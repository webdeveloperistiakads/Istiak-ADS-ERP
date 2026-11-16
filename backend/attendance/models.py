"""Attendance records and overtime entries (B4a). Provider sync/punch tables arrive with B4 RAMS."""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import PublicIdMixin, TenantModel


class DayStatus(models.TextChoices):
    ON_TIME = "on_time"
    LATE = "late"
    ABSENT = "absent"
    LEAVE = "leave"
    WEEKLY_OFF = "weekly_off"


class AttendanceRecord(TenantModel):
    """One employee-day. Check-in/out are UTC instants; the wire shows Dhaka HH:mm.

    `status` is stored for absent/leave/weekly_off; for punched days on_time/late is derived
    on read from the employee's office start and the company grace (settings can change).
    """

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    work_date = models.DateField()
    check_in_at = models.DateTimeField(null=True, blank=True)
    check_out_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=DayStatus.choices)
    source = models.CharField(max_length=16, default="provider")

    class Meta:
        db_table = "attendance_records"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "employee", "work_date"], name="attendance_records_day_uq"
            ),
            models.CheckConstraint(
                condition=Q(status__in=DayStatus.values), name="attendance_records_status_valid"
            ),
            models.CheckConstraint(
                condition=Q(check_in_at__isnull=True)
                | Q(check_out_at__isnull=True)
                | Q(check_out_at__gt=models.F("check_in_at")),
                name="attendance_records_out_after_in",
            ),
        ]
        indexes = [models.Index(fields=["company", "work_date", "status"])]

    def __str__(self) -> str:
        return f"{self.employee_id}@{self.work_date}"


class OvertimeStatus(models.TextChoices):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class OvertimeEntry(TenantModel, PublicIdMixin):
    """Time after office end. Approval approves the time only; points go through KPI review (B6)."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    attendance_record = models.ForeignKey(
        AttendanceRecord, on_delete=models.PROTECT, related_name="+"
    )
    work_date = models.DateField()
    office_end = models.TimeField()
    check_out = models.TimeField()
    reason = models.CharField(max_length=1000)
    status = models.CharField(
        max_length=16, choices=OvertimeStatus.choices, default=OvertimeStatus.PENDING
    )
    proposed_points = models.IntegerField(null=True, blank=True)
    awarded = models.IntegerField(default=0)
    kpi_status = models.CharField(max_length=16, blank=True, default="")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "overtime_entries"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="overtime_entries_public_id_uq"
            ),
            models.UniqueConstraint(
                fields=["company", "attendance_record", "office_end", "check_out"],
                name="overtime_entries_record_uq",
            ),
            models.CheckConstraint(
                condition=Q(check_out__gt=models.F("office_end")),
                name="overtime_entries_after_office_end",
            ),
            models.CheckConstraint(condition=Q(awarded__gte=0), name="overtime_entries_awarded"),
            models.CheckConstraint(
                condition=Q(status__in=OvertimeStatus.values), name="overtime_entries_status_valid"
            ),
        ]
        indexes = [models.Index(fields=["company", "status", "work_date", "employee"])]

    def __str__(self) -> str:
        return self.public_id
