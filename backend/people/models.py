"""People: departments, job roles (job titles), employees and schedule history (B3)."""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyTenantModel, PublicIdMixin, TenantModel

WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]


class Department(TenantModel, PublicIdMixin):
    name = models.CharField(max_length=80)
    normalized_name = models.CharField(max_length=80)
    short_name = models.CharField(max_length=80, blank=True, default="")
    lead_employee = models.ForeignKey(
        "people.Employee", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "departments"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="departments_public_id_uq"
            ),
            models.UniqueConstraint(
                fields=["company", "normalized_name"], name="departments_name_uq"
            ),
        ]

    def __str__(self) -> str:
        return self.name


class JobRole(TenantModel, PublicIdMixin):
    """A job title ("Media Buyer"), not an authorization role."""

    name = models.CharField(max_length=80)
    normalized_name = models.CharField(max_length=80)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name="+")
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "job_roles"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="job_roles_public_id_uq"),
            models.UniqueConstraint(
                fields=["company", "normalized_name"], name="job_roles_name_uq"
            ),
        ]

    def __str__(self) -> str:
        return self.name


class EmployeeStatus(models.TextChoices):
    ACTIVE = "active"
    ON_LEAVE = "on_leave"


class Employee(TenantModel):
    """Employee profile. The wire id is employee_code (IA-1024), never the bigint."""

    employee_code = models.CharField(max_length=7)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="employee"
    )
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name="+")
    job_role = models.ForeignKey(JobRole, on_delete=models.PROTECT, related_name="+")
    joining_date = models.DateField()
    base_salary = models.DecimalField(max_digits=14, decimal_places=2)
    # True once the salary lives in payroll.SalaryChange: the legacy base + increments are ignored.
    salary_migrated = models.BooleanField(default=False)
    office_start = models.TimeField()
    office_end = models.TimeField()
    working_hours = models.FloatField()
    grace_minutes = models.SmallIntegerField(default=10)
    weekly_off = models.JSONField(default=list)
    fingerprint_id = models.CharField(max_length=50, blank=True, default="")
    rams_username = models.CharField(max_length=64, blank=True, default="")
    fingerprint_status = models.CharField(
        max_length=32,
        choices=[
            ("not_linked", "Not Linked"),
            ("added_to_machine", "Added to Machine"),
            ("active", "Active"),
        ],
        default="not_linked",
    )
    reports_to = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    status = models.CharField(
        max_length=16, choices=EmployeeStatus.choices, default=EmployeeStatus.ACTIVE
    )

    class Meta:
        db_table = "employees"
        constraints = [
            models.UniqueConstraint(fields=["company", "employee_code"], name="employees_code_uq"),
            models.UniqueConstraint(fields=["company", "user"], name="employees_user_uq"),
            models.UniqueConstraint(
                fields=["company", "rams_username"],
                condition=~Q(rams_username=""),
                name="employees_rams_username_uq",
            ),
            models.CheckConstraint(
                condition=Q(fingerprint_status__in=["not_linked", "added_to_machine", "active"]),
                name="employees_fingerprint_status_valid",
            ),
            models.CheckConstraint(
                condition=Q(employee_code__regex=r"^IA-[0-9]{4}$"), name="employees_code_format"
            ),
            models.CheckConstraint(
                condition=Q(base_salary__gte=0, base_salary__lte=10_000_000),
                name="employees_salary_range",
            ),
            models.CheckConstraint(
                condition=Q(working_hours__gte=1, working_hours__lte=24),
                name="employees_hours_range",
            ),
            models.CheckConstraint(
                condition=Q(grace_minutes__gte=0, grace_minutes__lte=60),
                name="employees_grace_range",
            ),
            models.CheckConstraint(
                condition=Q(office_end__gt=models.F("office_start")), name="employees_office_order"
            ),
            models.CheckConstraint(
                condition=Q(status__in=EmployeeStatus.values), name="employees_status_valid"
            ),
            models.CheckConstraint(
                condition=~Q(reports_to=models.F("id")), name="employees_not_own_manager"
            ),
        ]
        indexes = [models.Index(fields=["company", "department", "status"])]

    def __str__(self) -> str:
        return self.employee_code


class EmployeeScheduleVersion(AppendOnlyTenantModel):
    """Append-only schedule snapshot (table employee_schedule_versions); never rewritten."""

    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name="+")
    effective_from = models.DateField()
    schedule_snapshot = models.JSONField()
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )

    class Meta:
        db_table = "employee_schedule_versions"
        indexes = [models.Index(fields=["company", "employee", "effective_from"])]

    def __str__(self) -> str:
        return f"{self.employee_id}@{self.effective_from}"
