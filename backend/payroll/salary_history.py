"""Salary history: one ordered list of changes per employee.

Entry types and what `amount` means:
  initial    the starting salary (absolute); exactly one, and it comes first
  increment  a raise (the amount added)
  decrement  a cut (the amount taken off)
  correction the salary is set to this amount from the month (absolute)

The salary of a month is the running result of every entry effective on or before it, so a
change from December never moves November. `old_amount`/`new_amount` on each row are a cache of
that running result, rewritten by `_rechain` after every write. An employee with no history yet
uses the legacy `employees.base_salary` + `salary_increments` rule (see `convert_legacy`).
"""

import datetime as dt
import uuid
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from core.audit import record_audit
from core.errors import ContractError
from core.models import Company
from core.tenancy import require_company_id
from payroll.dto import change_dto
from payroll.legacy_salary import convert_legacy
from payroll.models import PayrollMonth, SalaryChange, SalaryIncrement

MAX_SALARY = Decimal(10_000_000)
ABSOLUTE = ("initial", "correction")


def _changes(employee):
    return SalaryChange.objects.filter(employee=employee).order_by("effective_month", "pk")


def walk(entries):
    """[(entry, old, new)] for entries already in order."""
    running, out = Decimal(0), []
    for entry in entries:
        old = running
        if entry.change_type in ABSOLUTE:
            running = Decimal(entry.amount)
        elif entry.change_type == "increment":
            running = old + Decimal(entry.amount)
        else:
            running = old - Decimal(entry.amount)
        out.append((entry, old, running))
    return out


def salary_at(employee, day):
    """The base salary in force on `day` (its month included)."""
    entries = list(_changes(employee))
    if not entries:
        if employee.salary_migrated:
            return Decimal(0)
        total = SalaryIncrement.objects.filter(
            employee=employee, effective_date__lte=day
        ).aggregate(total=Sum("amount"))["total"] or Decimal(0)
        return employee.base_salary + total
    month, current = day.strftime("%Y-%m"), Decimal(0)
    for entry, _, new in walk(entries):
        if entry.effective_month <= month:
            current = new
    return current


def has_salary(employee) -> bool:
    return salary_at(employee, dt.date.max.replace(day=1)) > 0 or _changes(employee).exists()


def _finalized(month):
    return PayrollMonth.objects.filter(month=month, status="finalized").exists()


def _check_open(month):
    if _finalized(month):
        raise ContractError(409, "conflict", message="This payroll month is finalized.")


def salary_history(employee=None, *, admin=True):
    rows = SalaryChange.objects.select_related("employee", "changed_by", "updated_by").order_by(
        "created_at", "pk"
    )
    if employee is not None:
        rows = rows.filter(employee=employee)
    return [change_dto(row, admin=admin) for row in rows]


def _rechain(employee):
    for entry, old, new in walk(_changes(employee)):
        if entry.old_amount != old or entry.new_amount != new:
            SalaryChange.objects.filter(pk=entry.pk).update(old_amount=old, new_amount=new)


def _validate(employee, entries):
    """`entries` is the full ordered in-memory list after the change. Raises 422 on a bad chain."""
    errors = {}
    joined = employee.joining_date.strftime("%Y-%m")
    running = Decimal(0)
    for index, (entry, old, new) in enumerate(walk(entries)):
        running = new
        if entry.effective_month < joined:
            errors["effectiveMonth"] = ["The month can't be before the employee joined."]
        if index == 0 and entry.change_type != "initial":
            errors["changeType"] = ["Set the starting salary first."]
        if index > 0 and entry.change_type == "initial":
            errors["changeType"] = ["The starting salary can only be set once and must come first."]
        if entry.change_type in ("initial", "increment", "decrement") and entry.amount <= 0:
            errors["amount"] = ["Enter an amount above 0."]
        if entry.change_type == "correction" and new == old:
            errors["amount"] = ["That is already the salary."]
        if new < 0:
            errors["amount"] = ["The salary can't go below 0."]
        if new > MAX_SALARY or entry.amount > MAX_SALARY:
            errors["amount"] = ["That amount is too large."]
    del running
    if errors:
        raise ValidationError(errors)


def _reason(values, kind):
    reason = (values.get("reason") or "").strip()
    if kind != "initial" and not reason:
        raise ValidationError({"reason": ["A reason is required."]})
    return reason


def _ensure_history(employee, user):
    """First write for an employee that still has legacy data: move it into the history."""
    if _changes(employee).exists():
        return

    def make(**kw):
        return SalaryChange.objects.create(
            public_id=f"salary-{uuid.uuid4().hex[:12]}",
            employee=employee,
            old_amount=0,
            new_amount=0,
            change_type=kw["change_type"],
            amount=kw["amount"],
            effective_month=kw["month"],
            reason=kw["reason"],
            changed_by_id=kw["user_id"] or user.pk,
        )

    convert_legacy(employee, SalaryIncrement.objects.filter(employee=employee), make, user.pk)
    employee.__class__.objects.filter(pk=employee.pk).update(salary_migrated=True)
    employee.salary_migrated = True
    _rechain(employee)


def _lock(employee):
    from people.models import Employee

    Company.objects.select_for_update().get(pk=require_company_id())
    return Employee.objects.select_for_update().get(pk=employee.pk)


def _audit(request, action, employee, **meta):
    record_audit(
        request,
        action=action,
        subject_type="employee",
        subject_public_id=employee.employee_code,
        metadata={k: str(v) for k, v in meta.items()},
    )


def set_salary(request, employee, values):
    """Add one entry (initial / increment / decrement / correction)."""
    month, kind = values["effectiveMonth"], values["changeType"]
    from payroll import services

    with transaction.atomic():
        employee = _lock(employee)
        _check_open(month)
        first, _ = services.month_bounds(month)
        services.lock_months(first, first)
        _ensure_history(employee, request.user)
        existing = list(_changes(employee))
        reason = _reason(values, kind)
        new = SalaryChange(
            company_id=employee.company_id,
            public_id=f"salary-{uuid.uuid4().hex[:12]}",
            employee=employee,
            old_amount=0,
            new_amount=0,
            change_type=kind,
            amount=Decimal(values["amount"]),
            effective_month=month,
            reason=reason,
            changed_by=request.user,
        )
        # A new entry sorts after existing ones of the same month.
        ordered = sorted([*existing, new], key=lambda e: (e.effective_month, e.pk or 10**18))
        _validate(employee, ordered)
        new.save()
        _rechain(employee)
        new.refresh_from_db()
        _audit(request, "salary.changed", employee, type=kind, amount=new.amount, month=month)
        return new


def _get(public_id):
    row = SalaryChange.objects.select_related("employee").filter(public_id=public_id).first()
    if row is None:
        raise ContractError(404, "not_found")
    return row


def edit_salary_change(request, public_id, values):
    from payroll import services

    with transaction.atomic():
        row = _get(public_id)
        employee = _lock(row.employee)
        row = _get(public_id)
        old_month, month, kind = row.effective_month, values["effectiveMonth"], values["changeType"]
        _check_open(old_month)
        _check_open(month)
        first, _ = services.month_bounds(month)
        services.lock_months(first, first)
        row.change_type, row.effective_month = kind, month
        row.amount, row.reason = Decimal(values["amount"]), _reason(values, kind)
        ordered = sorted(
            [e for e in _changes(employee) if e.pk != row.pk] + [row],
            key=lambda e: (e.effective_month, e.pk),
        )
        _validate(employee, ordered)
        row.updated_by, row.edited_at = request.user, timezone.now()
        row.save()
        _rechain(employee)
        _audit(request, "salary.change_edited", employee, type=kind, amount=row.amount, month=month)
        return row


def delete_salary_change(request, public_id):
    with transaction.atomic():
        row = _get(public_id)
        employee = _lock(row.employee)
        _check_open(row.effective_month)
        rest = [e for e in _changes(employee) if e.pk != row.pk]
        if row.change_type == "initial" and rest:
            raise ValidationError(
                {
                    "changeType": [
                        "Delete the later changes first: they build on the starting salary."
                    ]
                }
            )
        _validate(employee, rest)
        month = row.effective_month
        row.delete()
        _rechain(employee)
        _audit(request, "salary.change_deleted", employee, month=month)


def set_many(request, month, items):
    """Starting salaries for several employees in one transaction (all or nothing)."""
    from people.models import Employee

    if not items:
        raise ValidationError({"items": ["Add at least one salary."]})
    with transaction.atomic():
        made = []
        for item in items:
            employee = Employee.objects.filter(employee_code=item["employeeId"]).first()
            if employee is None:
                raise ContractError(404, "not_found")
            if has_salary(employee):
                raise ValidationError(
                    {"items": [f"{employee.employee_code} already has a salary."]}
                )
            made.append(
                set_salary(
                    request,
                    employee,
                    {
                        "amount": item["amount"],
                        "changeType": "initial",
                        "effectiveMonth": month,
                        "reason": "",
                    },
                )
            )
        return made
