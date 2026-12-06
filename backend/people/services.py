"""People mutations: validate references, write, audit, all in one transaction."""

from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import ValidationError

from accounts.models import AvatarTone, User
from core.audit import record_audit
from people.models import Department, Employee, EmployeeScheduleVersion, JobRole
from people.validation import normalize_name

TONES = AvatarTone.values


def _unique_public_id(model, name: str) -> str:
    base = slugify(name)[:180] or "item"
    candidate, n = base, 2
    while model.objects.filter(public_id=candidate).exists():
        candidate, n = f"{base}-{n}", n + 1
    return candidate


def _name_taken(model, name: str, exclude_pk=None) -> bool:
    queryset = model.objects.filter(normalized_name=normalize_name(name))
    if exclude_pk is not None:
        queryset = queryset.exclude(pk=exclude_pk)
    return queryset.exists()


def _dup(field: str, message: str):
    return ValidationError({field: [message]})


# --- departments and job roles -------------------------------------------------------------


def save_department(request, values: dict, department: Department | None = None) -> Department:
    name = values["name"]
    if _name_taken(Department, name, department.pk if department else None):
        raise _dup("name", "A department with this name already exists.")
    try:
        with transaction.atomic():
            if department is None:
                department = Department.objects.create(
                    public_id=_unique_public_id(Department, name),
                    name=name,
                    normalized_name=normalize_name(name),
                )
                action = "department.created"
            else:
                old = department.name
                department.name, department.normalized_name = name, normalize_name(name)
                department.save()
                action = "department.renamed" if old != name else "department.saved"
            record_audit(
                request,
                action=action,
                subject_type="department",
                subject_public_id=department.public_id,
                metadata={"name": name},
            )
    except IntegrityError as exc:
        raise _dup("name", "A department with this name already exists.") from exc
    return department


def save_role(request, values: dict, role: JobRole | None = None) -> JobRole:
    name = values["name"]
    department = Department.objects.filter(public_id=values["departmentId"]).first()
    if department is None:
        raise _dup("departmentId", "Pick an existing department.")
    if _name_taken(JobRole, name, role.pk if role else None):
        raise _dup("name", "A role with this name already exists.")
    try:
        with transaction.atomic():
            if role is None:
                role = JobRole.objects.create(
                    public_id=_unique_public_id(JobRole, name),
                    name=name,
                    normalized_name=normalize_name(name),
                    department=department,
                )
                action = "role.created"
            else:
                role.name, role.normalized_name, role.department = (
                    name,
                    normalize_name(name),
                    department,
                )
                role.save()
                action = "role.saved"
            record_audit(
                request,
                action=action,
                subject_type="job_role",
                subject_public_id=role.public_id,
                metadata={"name": name, "departmentId": department.public_id},
            )
    except IntegrityError as exc:
        raise _dup("name", "A role with this name already exists.") from exc
    return role


# --- employees ------------------------------------------------------------------------------

SCHEDULE_FIELDS = ("office_start", "office_end", "working_hours", "grace_minutes", "weekly_off")


def _schedule_snapshot(employee: Employee) -> dict:
    return {
        "officeStart": employee.office_start.strftime("%H:%M"),
        "officeEnd": employee.office_end.strftime("%H:%M"),
        "workingHours": employee.working_hours,
        "graceMinutes": employee.grace_minutes,
        "weeklyOff": list(employee.weekly_off),
        "departmentId": employee.department.public_id,
        "roleId": employee.job_role.public_id,
    }


def _resolve_references(values: dict, employee: Employee | None) -> dict:
    errors: dict[str, list[str]] = {}
    department = Department.objects.filter(public_id=values["departmentId"]).first()
    role = JobRole.objects.filter(public_id=values["roleId"]).first()
    if department is None:
        errors["departmentId"] = ["Pick an existing department."]
    if role is None:
        errors["roleId"] = ["Pick an existing role."]
    manager = None
    if values["reportsTo"]:
        manager = Employee.objects.filter(employee_code=values["reportsTo"]).first()
        if manager is None or (employee is not None and manager.pk == employee.pk):
            errors["reportsTo"] = ["Pick another existing employee."]
    if employee is None and Employee.objects.filter(employee_code=values["id"]).exists():
        errors["id"] = ["This employee ID is already in use."]
    taken = User.objects.filter(username=values["username"])
    if employee is not None:
        taken = taken.exclude(pk=employee.user_id)
    if taken.exists():
        errors["username"] = ["This username is already taken."]
    if errors:
        raise ValidationError(errors)
    return {"department": department, "role": role, "manager": manager}


def _apply(employee: Employee, values: dict, refs: dict) -> None:
    employee.department = refs["department"]
    employee.job_role = refs["role"]
    employee.reports_to = refs["manager"]
    employee.joining_date = values["joiningDate"]
    if employee.pk is None:
        employee.base_salary = 0  # the amount is recorded as the "initial" salary change
    employee.fingerprint_id = values["fingerprintId"]
    employee.working_hours = float(values["workingHours"])
    employee.office_start = values["officeStart"]
    employee.office_end = values["officeEnd"]
    employee.grace_minutes = int(values["graceMinutes"])
    employee.weekly_off = values["weeklyOff"]
    employee.status = values["status"]


def _record_form_salary(request, employee: Employee, amount) -> None:
    """The form's optional base salary: one salary-history record from the current month on."""
    from attendance.policy import business_today
    from payroll.salary_history import has_salary
    from payroll.services import salary_at, set_salary

    if amount is None:
        return
    today = business_today()
    current = salary_at(employee, today)
    if Decimal(amount) == current:
        return
    month = max(today.strftime("%Y-%m"), employee.joining_date.strftime("%Y-%m"))
    kind = "initial" if not has_salary(employee) else "correction"
    set_salary(
        request,
        employee,
        {
            "amount": int(amount),
            "changeType": kind,
            "effectiveMonth": month,
            "reason": "" if kind == "initial" else "Changed in the employee form",
        },
    )


def create_employee(request, values: dict) -> Employee:
    """Profile + login account atomically. A temporary password makes the login usable at once
    (first sign-in forces new_password); without one the login stays credential-pending."""
    refs = _resolve_references(values, None)
    try:
        with transaction.atomic():
            user = User(
                company_id=request.user.company_id,
                username=values["username"],
                full_name=values["fullName"],
                role="employee",
                avatar_tone=TONES[int(values["id"][-4:]) % len(TONES)],
                must_change_password=True,
            )
            if values["tempPassword"]:
                user.set_password(values["tempPassword"])
                user.credential_ready = True
            else:
                user.set_unusable_password()
                user.credential_ready = False
            user.save()
            employee = Employee(company_id=user.company_id, employee_code=values["id"], user=user)
            _apply(employee, values, refs)
            employee.save()
            _record_form_salary(request, employee, values.get("baseSalary"))
            EmployeeScheduleVersion.objects.create(
                employee=employee,
                effective_from=timezone.localdate(),
                schedule_snapshot=_schedule_snapshot(employee),
                changed_by=request.user,
            )
            record_audit(
                request,
                action="employee.created",
                subject_type="employee",
                subject_public_id=employee.employee_code,
                metadata={"username": user.username, "temporaryPasswordSet": user.credential_ready},
            )
    except IntegrityError as exc:
        raise ValidationError({"id": ["This employee ID or username is already in use."]}) from exc
    return employee


def update_employee(request, employee: Employee, values: dict) -> Employee:
    if values["id"] != employee.employee_code:
        raise ValidationError({"id": ["The employee ID cannot change."]})
    refs = _resolve_references(values, employee)
    before = _schedule_snapshot(employee)
    try:
        with transaction.atomic():
            from core.models import Company

            Company.objects.select_for_update().get(pk=request.user.company_id)
            employee.refresh_from_db()
            from attendance.policy import business_today
            from payroll.services import salary_at

            old_salary = salary_at(employee, business_today())
            user = employee.user
            user.username = values["username"]
            user.full_name = values["fullName"]
            user.save(update_fields=["username", "full_name", "updated_at"])
            _apply(employee, values, refs)
            employee.save()
            _record_form_salary(request, employee, values.get("baseSalary"))
            after = _schedule_snapshot(employee)
            if after != before:
                EmployeeScheduleVersion.objects.create(
                    employee=employee,
                    effective_from=timezone.localdate(),
                    schedule_snapshot=after,
                    changed_by=request.user,
                )
            metadata = {"scheduleChanged": after != before}
            if values.get("baseSalary") is not None and old_salary != values["baseSalary"]:
                metadata["baseSalary"] = {"old": str(old_salary), "new": str(values["baseSalary"])}
            record_audit(
                request,
                action="employee.updated",
                subject_type="employee",
                subject_public_id=employee.employee_code,
                metadata=metadata,
            )
    except IntegrityError as exc:
        raise ValidationError({"username": ["This username is already taken."]}) from exc
    return employee
