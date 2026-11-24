"""Attendance records and overtime entries (B4a). Provider sync/punch tables arrive with B4 RAMS."""

import datetime as dt

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyTenantModel, PublicIdMixin, TenantModel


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
    source = models.CharField(max_length=32, default="provider")
    edited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    edit_reason = models.TextField(blank=True, default="")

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

    def __init__(self, *args, **kwargs):
        if not args and "status" not in kwargs:
            kwargs["status"] = DayStatus.ON_TIME
        super().__init__(*args, **kwargs)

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

    @property
    def minutes(self) -> int:
        from attendance.policy import overtime_minutes

        return overtime_minutes(self.office_end, self.check_out)

    @property
    def source(self) -> str:
        return self.attendance_record.source if self.attendance_record_id else "fingerprint"


class LeaveStatus(models.TextChoices):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class LeaveRequest(TenantModel, PublicIdMixin):
    """Paid leave (PL) for inclusive dates. Approved leave overlays the calendar as "leave"."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    from_date = models.DateField()
    to_date = models.DateField()
    type = models.CharField(max_length=8, default="paid")
    reason = models.CharField(max_length=1000)
    status = models.CharField(
        max_length=16, choices=LeaveStatus.choices, default=LeaveStatus.PENDING
    )
    requested_at = models.DateTimeField()
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_reason = models.CharField(max_length=1000, blank=True, default="")

    class Meta:
        db_table = "leave_requests"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="leave_requests_public_id_uq"
            ),
            models.CheckConstraint(
                condition=Q(to_date__gte=models.F("from_date")), name="leave_requests_range"
            ),
            models.CheckConstraint(condition=Q(type="paid"), name="leave_requests_paid_only"),
            models.CheckConstraint(
                condition=Q(status__in=LeaveStatus.values), name="leave_requests_status_valid"
            ),
        ]
        indexes = [models.Index(fields=["company", "employee", "from_date", "to_date", "status"])]

    def __str__(self) -> str:
        return self.public_id


class LeaveDecision(AppendOnlyTenantModel):
    """The one final decision on a leave request (append-only)."""

    leave_request = models.OneToOneField(LeaveRequest, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=16)
    reason = models.CharField(max_length=1000, blank=True, default="")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField()

    class Meta:
        db_table = "leave_decisions"
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=["approved", "rejected"]), name="leave_decisions_status"
            ),
            models.CheckConstraint(
                condition=~Q(status="rejected") | ~Q(reason=""),
                name="leave_decisions_reject_reason",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.leave_request_id}:{self.status}"


class SyncRun(TenantModel, PublicIdMixin):
    """One provider sync for a company (table `attendance_sync_runs`)."""

    provider = models.CharField(max_length=32, default="stellar_rams")
    status = models.CharField(max_length=16, default="running")
    cursor_before = models.CharField(max_length=200, blank=True, default="")
    cursor_after = models.CharField(max_length=200, blank=True, default="")
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)
    inserted_count = models.IntegerField(default=0)
    duplicate_count = models.IntegerField(default=0)
    unmapped_count = models.IntegerField(default=0)
    safe_error_code = models.CharField(max_length=80, blank=True, default="")
    # Queued sync provenance: who asked, and the client's Idempotency-Key (when supplied).
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    request_key = models.CharField(max_length=100, blank=True, default="")

    class Meta:
        db_table = "attendance_sync_runs"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="sync_runs_public_id_uq"),
            models.UniqueConstraint(
                fields=["company", "request_key"],
                condition=~Q(request_key=""),
                name="sync_runs_request_key_uq",
            ),
            models.CheckConstraint(
                condition=Q(status__in=["queued", "running", "succeeded", "failed"]),
                name="sync_runs_status",
            ),
            models.CheckConstraint(
                condition=Q(inserted_count__gte=0, duplicate_count__gte=0, unmapped_count__gte=0),
                name="sync_runs_counts",
            ),
        ]
        indexes = [models.Index(fields=["company", "provider", "status", "created_at"])]

    def __str__(self) -> str:
        return self.public_id


class AttendancePunch(AppendOnlyTenantModel):
    """A raw provider punch, kept as evidence (table `attendance_punches`).

    Unmapped persons stay stored with employee NULL; nobody is guessed by name.
    """

    sync_run = models.ForeignKey(
        SyncRun, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    employee = models.ForeignKey(
        "people.Employee", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    provider_person_id = models.CharField(max_length=150)
    provider_event_id = models.CharField(max_length=200, blank=True, default="")
    provider_device_id = models.CharField(max_length=150, blank=True, default="")
    direction = models.CharField(max_length=20, blank=True, default="")
    dedupe_key = models.CharField(max_length=64)
    punched_at = models.DateTimeField()
    raw_payload = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "attendance_punches"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "dedupe_key"], name="attendance_punches_dedupe_uq"
            )
        ]
        indexes = [
            models.Index(fields=["company", "employee", "punched_at"]),
            models.Index(fields=["company", "provider_person_id", "punched_at"]),
        ]

    def __init__(self, *args, **kwargs):
        if not args:
            if "punch_time" in kwargs and "punched_at" not in kwargs:
                kwargs["punched_at"] = kwargs.pop("punch_time")
            kwargs.pop("work_date", None)
            kwargs.pop("is_matched", None)
            if "rams_username" in kwargs and "provider_person_id" not in kwargs:
                kwargs["provider_person_id"] = kwargs.pop("rams_username")
            if "dedupe_key" not in kwargs:
                import uuid

                kwargs["dedupe_key"] = uuid.uuid4().hex
        super().__init__(*args, **kwargs)

    @property
    def punch_time(self):
        return self.punched_at

    @punch_time.setter
    def punch_time(self, val):
        self.punched_at = val

    @property
    def rams_username(self):
        return self.provider_person_id

    @rams_username.setter
    def rams_username(self, val):
        self.provider_person_id = val

    @property
    def is_matched(self):
        return self.employee_id is not None

    @property
    def work_date(self):
        from attendance.sync import get_work_date_for_instant

        return get_work_date_for_instant(self.punched_at)

    def __str__(self) -> str:
        return self.dedupe_key


class SourceCorrectionFlag(TenantModel):
    """Late provider evidence requires review; it never rewrites frozen payroll."""

    source_type = models.CharField(max_length=40, default="attendance")
    source_public_id = models.CharField(max_length=200)
    payroll_month = models.ForeignKey("payroll.PayrollMonth", on_delete=models.PROTECT, null=True)
    report = models.ForeignKey("reports.DailyReport", on_delete=models.PROTECT, null=True)
    scope_key = models.CharField(max_length=64)
    old_hash = models.CharField(max_length=64)
    new_hash = models.CharField(max_length=64)
    status = models.CharField(max_length=16, default="open")
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    reason = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "source_correction_flags"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "scope_key", "new_hash"], name="source_correction_hash_uq"
            ),
            models.CheckConstraint(
                condition=Q(status__in=["open", "reviewed"]), name="source_correction_status"
            ),
        ]
        indexes = [models.Index(fields=["company", "status", "created_at"])]

    def __str__(self):
        return self.source_public_id


class Meeting(TenantModel, PublicIdMixin):
    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    work_date = models.DateField()
    title = models.CharField(max_length=200)
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    note = models.CharField(max_length=1000, blank=True)
    version = models.PositiveIntegerField(default=1)
    idempotency_key = models.CharField(max_length=100, blank=True)
    request_fingerprint = models.CharField(max_length=64, blank=True)

    class Meta:
        db_table = "meetings"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="meeting_public_uq"),
            models.UniqueConstraint(
                fields=["company", "employee", "idempotency_key"],
                condition=~Q(idempotency_key=""),
                name="meeting_retry_uq",
            ),
            models.CheckConstraint(
                condition=Q(end_at__gt=models.F("start_at")), name="meeting_time_order"
            ),
            models.CheckConstraint(
                condition=Q(
                    work_date=models.functions.TruncDate(
                        models.F("start_at") + dt.timedelta(hours=6)
                    )
                )
                & Q(
                    work_date=models.functions.TruncDate(models.F("end_at") + dt.timedelta(hours=6))
                ),
                name="meeting_dhaka_date",
            ),
            models.CheckConstraint(condition=Q(version__gte=1), name="meeting_version"),
        ]
        indexes = [models.Index(fields=["company", "employee", "work_date", "start_at"])]

    def __str__(self):
        return self.public_id


class BreakEntry(TenantModel, PublicIdMixin):
    """Lunch Zone break: report time source and the active-break write gate (core.access)."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True)
    ended_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    end_reason = models.CharField(max_length=500, blank=True)
    reminded_at = models.DateTimeField(null=True)
    version = models.PositiveIntegerField(default=1)
    idempotency_key = models.CharField(max_length=100, blank=True)

    class Meta:
        db_table = "break_entries"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="break_public_uq"),
            models.UniqueConstraint(
                fields=["company", "employee", "idempotency_key"],
                condition=~Q(idempotency_key=""),
                name="break_start_key_uq",
            ),
            models.UniqueConstraint(
                fields=["company", "employee"],
                condition=Q(ended_at__isnull=True),
                name="break_one_active_uq",
            ),
            models.CheckConstraint(
                condition=Q(ended_at__isnull=True) | Q(ended_at__gte=models.F("started_at")),
                name="break_time_order",
            ),
            models.CheckConstraint(condition=Q(version__gte=1), name="break_version"),
            models.CheckConstraint(
                condition=Q(ended_by__isnull=True) | ~Q(end_reason=""), name="break_admin_reason"
            ),
        ]
        indexes = [models.Index(fields=["company", "employee", "started_at"])]

    def __str__(self):
        return self.public_id


class AttendanceCorrection(TenantModel, PublicIdMixin):
    """Employee or admin attendance correction request / audit log."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    work_date = models.DateField()
    field = models.CharField(max_length=16, choices=[("login", "Login"), ("logout", "Logout")])
    old_time = models.TimeField(null=True, blank=True)
    new_time = models.TimeField()
    reason = models.TextField()
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="requested_corrections"
    )
    status = models.CharField(
        max_length=16,
        choices=[
            ("pending", "Pending"),
            ("approved", "Approved"),
            ("rejected", "Rejected"),
            ("admin_edit", "Admin Edit"),
        ],
        default="pending",
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="decided_corrections",
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_reason = models.CharField(max_length=500, blank=True, default="")

    class Meta:
        db_table = "attendance_corrections"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="attendance_corrections_public_id_uq"
            ),
            models.CheckConstraint(
                condition=Q(field__in=["login", "logout"]),
                name="attendance_corrections_field_valid",
            ),
            models.CheckConstraint(
                condition=Q(status__in=["pending", "approved", "rejected", "admin_edit"]),
                name="attendance_corrections_status_valid",
            ),
        ]
        indexes = [
            models.Index(fields=["company", "employee", "work_date"]),
            models.Index(fields=["company", "status", "created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.employee_id}@{self.work_date}:{self.field}"


class StellarSyncState(TenantModel):
    """Health and status of the Stellar RAMS pull sync for a company."""

    last_cursor = models.CharField(max_length=128, blank=True, default="")
    last_punch_time = models.DateTimeField(null=True, blank=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default="")
    last_error_at = models.DateTimeField(null=True, blank=True)
    last_user_sync_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "stellar_sync_state"
        constraints = [
            models.UniqueConstraint(fields=["company"], name="stellar_sync_state_company_uq"),
        ]

    def __str__(self) -> str:
        return f"stellar_sync:{self.company_id}"


class MachineUser(TenantModel):
    """Enrolled biometric machine user profile."""

    registration_id = models.CharField(max_length=64)
    name_on_machine = models.CharField(max_length=200, blank=True, default="")
    department = models.CharField(max_length=200, blank=True, default="")
    phone = models.CharField(max_length=50, blank=True, default="")
    device_id = models.CharField(max_length=100, blank=True, default="")
    last_seen_at = models.DateTimeField(null=True, blank=True)
    employee = models.ForeignKey(
        "people.Employee",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="machine_users",
    )

    class Meta:
        db_table = "machine_users"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "registration_id"],
                name="machine_users_company_reg_uq",
            ),
        ]
        indexes = [
            models.Index(fields=["company", "registration_id"]),
            models.Index(fields=["company", "employee"]),
        ]

    def __str__(self) -> str:
        return f"{self.registration_id}:{self.name_on_machine}"

