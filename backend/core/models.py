"""Company root table and the tenant base models (docs/backend/backend-plan.md, notation T/A/P)."""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from core.tenancy import TenantManager


class Company(models.Model):
    """Root tenant. Its primary key column is `company_id` (UUID)."""

    company_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)
    slug = models.CharField(max_length=100, unique=True)
    timezone = models.CharField(max_length=64, default="Asia/Dhaka")
    currency = models.CharField(max_length=3, default="BDT")
    locale = models.CharField(max_length=16, default="en")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "companies"
        constraints = [
            models.CheckConstraint(
                condition=Q(timezone="Asia/Dhaka"), name="companies_timezone_dhaka"
            ),
            models.CheckConstraint(condition=Q(currency="BDT"), name="companies_currency_bdt"),
        ]

    def __str__(self) -> str:
        return self.name


class TenantModel(models.Model):
    """Base "T": bigint id, required company_id, created_at/updated_at.

    `objects` is fail-closed and company-scoped. `all_companies` is the explicit unscoped
    manager for commands and framework internals only; never use it in a request path.
    """

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, db_column="company_id", related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = TenantManager()
    all_companies = models.Manager()  # noqa: DJ012 (a manager, not a field)

    class Meta:
        abstract = True
        base_manager_name = "all_companies"


class AppendOnlyTenantModel(models.Model):
    """Base "A": like T without updated_at. Rows are never updated or deleted."""

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, db_column="company_id", related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    objects = TenantManager()
    all_companies = models.Manager()  # noqa: DJ012 (a manager, not a field)

    class Meta:
        abstract = True
        base_manager_name = "all_companies"


class PublicIdMixin(models.Model):
    """Adds "P": a string public_id used on the wire, unique per company."""

    public_id = models.CharField(max_length=200)

    class Meta:
        abstract = True


class AppendOnlyError(RuntimeError):
    """An append-only row was updated or deleted."""


class CompanySettings(TenantModel):
    """One row per company (table `company_settings`). Name/timezone/currency live on companies."""

    phone = models.CharField(max_length=30, blank=True, default="")
    address = models.CharField(max_length=250, blank=True, default="")
    office_start = models.TimeField()
    office_end = models.TimeField()
    grace_minutes = models.SmallIntegerField(default=10)
    lates_per_deduction = models.SmallIntegerField(default=3)
    salary_day_divisor = models.SmallIntegerField(default=30)
    point_value = models.DecimalField(max_digits=14, decimal_places=2, default=100)
    late_kpi_enabled = models.BooleanField(default=False)
    sync_interval_minutes = models.SmallIntegerField(default=15)
    notify_points = models.BooleanField(default=True)
    notify_complaints = models.BooleanField(default=True)
    notify_overtime = models.BooleanField(default=True)
    # Stellar RAMS: account is not secret; the credential is Fernet-encrypted and never read back.
    stellar_account = models.CharField(max_length=120, blank=True, default="")
    stellar_credential_encrypted = models.TextField(blank=True, default="")
    # Company logo (PNG/JPEG/WEBP, square, 256-4096 px, <= 1 MB), checked by core.branding.
    # `logo_sha` doubles as the cache-busting version in /company/logo?v=<sha>.
    logo = models.BinaryField(blank=True, default=b"")
    logo_content_type = models.CharField(max_length=20, blank=True, default="")
    logo_sha = models.CharField(max_length=16, blank=True, default="")
    logo_updated_at = models.DateTimeField(null=True, blank=True)
    version = models.IntegerField(default=1)

    class Meta:
        db_table = "company_settings"
        constraints = [
            models.UniqueConstraint(fields=["company"], name="company_settings_company_uq"),
            models.CheckConstraint(
                condition=Q(office_end__gt=models.F("office_start")),
                name="company_settings_office_order",
            ),
            models.CheckConstraint(
                condition=Q(grace_minutes__gte=0, grace_minutes__lte=60),
                name="company_settings_grace_range",
            ),
            models.CheckConstraint(
                condition=Q(lates_per_deduction__gte=1, lates_per_deduction__lte=31),
                name="company_settings_lates_range",
            ),
            models.CheckConstraint(
                condition=Q(salary_day_divisor=30), name="company_settings_divisor_30"
            ),
            models.CheckConstraint(
                condition=Q(point_value__gte=1, point_value__lte=10000)
                & Q(point_value=models.functions.Floor("point_value")),
                name="company_settings_point_value_integer",
            ),
            models.CheckConstraint(
                condition=Q(sync_interval_minutes__in=[1, 5, 10, 15, 30]),
                name="company_settings_sync_interval",
            ),
            models.CheckConstraint(condition=Q(version__gte=1), name="company_settings_version"),
        ]

    def __str__(self) -> str:
        return f"settings v{self.version}"


class AuditEvent(AppendOnlyTenantModel):
    """Append-only audit log (table `audit_events`); metadata holds allowlisted non-secrets."""

    actor_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
    )
    action = models.CharField(max_length=100)
    subject_type = models.CharField(max_length=40)
    subject_public_id = models.CharField(max_length=200)
    request_id = models.UUIDField(null=True, blank=True)
    metadata = models.JSONField(default=dict)
    occurred_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "audit_events"
        indexes = [
            models.Index(fields=["company", "occurred_at"]),
            models.Index(fields=["company", "subject_type", "subject_public_id"]),
            models.Index(fields=["company", "actor_user"]),
        ]

    def __str__(self) -> str:
        return f"{self.action} {self.subject_type}:{self.subject_public_id}"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("audit_events rows cannot be updated.")
        if self.actor_user_id is not None and self.actor_user.company_id != self.company_id:
            raise ValueError("Audit actor must belong to the same company.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("audit_events rows cannot be deleted.")

    @property
    def target_id(self):
        return self.subject_public_id


class OutboxEvent(TenantModel):
    """Transactional outbox (table `outbox_events`): written in the business transaction."""

    event_key = models.CharField(max_length=300)
    type = models.CharField(max_length=80)
    aggregate_type = models.CharField(max_length=40)
    aggregate_id = models.BigIntegerField(null=True, blank=True)
    payload = models.JSONField(default=dict)
    available_at = models.DateTimeField(default=timezone.now)
    published_at = models.DateTimeField(null=True, blank=True)
    attempts = models.IntegerField(default=0)
    safe_error_code = models.CharField(max_length=80, blank=True, default="")

    class Meta:
        db_table = "outbox_events"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "event_key", "type"], name="outbox_events_key_uq"
            ),
            models.CheckConstraint(condition=Q(attempts__gte=0), name="outbox_events_attempts"),
        ]
        indexes = [
            models.Index(fields=["published_at", "available_at"]),
            models.Index(fields=["company", "created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.type} {self.event_key}"


class Job(models.Model):
    """Database job queue (table `jobs`), drained by cron via `run_jobs` (planned).

    company_id is nullable only for explicit global maintenance jobs.
    """

    company = models.ForeignKey(
        Company,
        on_delete=models.PROTECT,
        db_column="company_id",
        null=True,
        blank=True,
        related_name="+",
    )
    queue = models.CharField(max_length=64, default="default")
    job_type = models.CharField(max_length=80)
    payload = models.JSONField(default=dict)
    attempts = models.SmallIntegerField(default=0)
    max_attempts = models.SmallIntegerField(default=3)
    available_at = models.DateTimeField(default=timezone.now)
    reserved_at = models.DateTimeField(null=True, blank=True)
    reserved_by = models.CharField(max_length=100, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "jobs"
        constraints = [
            models.CheckConstraint(
                condition=Q(attempts__gte=0, max_attempts__gte=1), name="jobs_attempts"
            ),
        ]
        indexes = [models.Index(fields=["queue", "reserved_at", "available_at"])]

    def __str__(self) -> str:
        return f"{self.job_type} ({self.queue})"
