"""Salary baselines plus increments, month locks and immutable payroll snapshots."""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyError, AppendOnlyTenantModel, PublicIdMixin, TenantModel


class SalaryIncrement(AppendOnlyTenantModel, PublicIdMixin):
    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    effective_date = models.DateField()
    reason = models.CharField(max_length=200)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    idempotency_key = models.CharField(max_length=100, null=True)  # noqa: DJ001 (unique retry key)
    request_fingerprint = models.CharField(max_length=64, blank=True)

    class Meta:
        db_table = "salary_increments"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="increment_public_uq"),
            models.UniqueConstraint(
                fields=["company", "created_by", "idempotency_key"], name="increment_retry_uq"
            ),
            models.CheckConstraint(
                condition=Q(amount__gt=0, amount__lte=1000000)
                & Q(amount=models.functions.Floor("amount")),
                name="increment_amount_integer",
            ),
        ]
        indexes = [models.Index(fields=["company", "employee", "effective_date"])]

    def __str__(self):
        return self.public_id

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("Salary increments cannot be updated.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("Salary increments cannot be deleted.")


class SalaryChange(TenantModel, PublicIdMixin):
    """One row per base-salary change: the salary history. A month uses the latest change whose
    effective_month is on or before it, so editing from December never touches November."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    # initial/correction: the salary itself; increment/decrement: the amount added or taken off.
    amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    # Cache of the running result, rewritten by payroll.salary_history._rechain.
    old_amount = models.DecimalField(max_digits=14, decimal_places=2)
    new_amount = models.DecimalField(max_digits=14, decimal_places=2)
    change_type = models.CharField(max_length=16)
    effective_month = models.CharField(max_length=7)
    reason = models.CharField(max_length=200, blank=True, default="")
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    edited_at = models.DateTimeField(null=True)

    class Meta:
        db_table = "salary_changes"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="salary_change_public_uq"
            ),
            models.CheckConstraint(
                condition=Q(new_amount__gte=0, new_amount__lte=10_000_000, old_amount__gte=0),
                name="salary_change_amount_range",
            ),
            models.CheckConstraint(
                condition=Q(change_type__in=["initial", "increment", "decrement", "correction"]),
                name="salary_change_type",
            ),
            models.CheckConstraint(
                condition=Q(effective_month__regex=r"^[0-9]{4}-(0[1-9]|1[0-2])$"),
                name="salary_change_month",
            ),
        ]
        indexes = [models.Index(fields=["company", "employee", "effective_month"])]

    def __str__(self):
        return self.public_id


class PayrollMonth(TenantModel):
    month = models.CharField(max_length=7)
    status = models.CharField(max_length=16, default="open")
    finalized_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    finalized_at = models.DateTimeField(null=True)
    policy_snapshot = models.JSONField(default=dict)
    points_snapshot = models.JSONField(default=list)
    attendance_snapshot = models.JSONField(default=list)
    source_hash = models.CharField(max_length=64, blank=True)
    idempotency_key = models.CharField(max_length=100, blank=True)

    class Meta:
        db_table = "payroll_months"
        constraints = [
            models.UniqueConstraint(fields=["company", "month"], name="payroll_month_uq"),
            models.CheckConstraint(
                condition=Q(status__in=["open", "finalized"]), name="payroll_month_status"
            ),
            models.CheckConstraint(
                condition=Q(month__regex=r"^[0-9]{4}-(0[1-9]|1[0-2])$")
                & ~Q(month__startswith="0000"),
                name="payroll_month_real",
            ),
        ]

    def __str__(self):
        return self.month

    def save(self, *args, **kwargs):
        if self.pk and PayrollMonth.all_companies.filter(pk=self.pk, status="finalized").exists():
            raise AppendOnlyError("Finalized payroll cannot be updated.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.status == "finalized":
            raise AppendOnlyError("Finalized payroll cannot be deleted.")
        return super().delete(*args, **kwargs)


class PayrollEmployeeSnapshot(AppendOnlyTenantModel):
    payroll_month = models.ForeignKey(PayrollMonth, on_delete=models.PROTECT, related_name="rows")
    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    base = models.DecimalField(max_digits=18, decimal_places=2)
    bonus = models.DecimalField(max_digits=18, decimal_places=2)
    point_deductions = models.DecimalField(max_digits=18, decimal_places=2)
    late_deductions = models.DecimalField(max_digits=18, decimal_places=2)
    day_rate = models.DecimalField(max_digits=18, decimal_places=2)
    net = models.DecimalField(max_digits=18, decimal_places=2)
    late_days = models.PositiveIntegerField()
    late_deduction_days = models.PositiveIntegerField()
    paid_leave_days = models.PositiveIntegerField()
    points_earned = models.PositiveIntegerField()
    points_deducted = models.PositiveIntegerField()
    row_snapshot = models.JSONField()

    class Meta:
        db_table = "payroll_employee_snapshots"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "payroll_month", "employee"], name="payroll_employee_uq"
            )
        ]

    def __str__(self):
        return f"{self.payroll_month_id}:{self.employee_id}"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("Payroll snapshots cannot be updated.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("Payroll snapshots cannot be deleted.")
