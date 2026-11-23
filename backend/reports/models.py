"""Structured daily reports; PDF binaries stay in the browser."""

from django.db import models
from django.db.models import Q

from core.models import AppendOnlyError, AppendOnlyTenantModel, PublicIdMixin, TenantModel


class DailyReport(TenantModel, PublicIdMixin):
    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    report_date = models.DateField()
    name_snapshot = models.CharField(max_length=100)
    username_snapshot = models.CharField(max_length=100)
    role_snapshot = models.CharField(max_length=100)
    day_note = models.CharField(max_length=1000, blank=True)
    status = models.CharField(max_length=16, default="draft")
    submitted_at = models.DateTimeField(null=True)
    source_version = models.CharField(max_length=100, default="auto")
    scheduled_seconds = models.FloatField(null=True)
    done_count = models.PositiveSmallIntegerField(null=True)
    upcoming_count = models.PositiveSmallIntegerField(null=True)
    pdf_metadata = models.JSONField(null=True)
    canonical_sha256 = models.CharField(max_length=64, blank=True)

    class Meta:
        db_table = "daily_reports"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="daily_report_public_uq"),
            models.UniqueConstraint(
                fields=["company", "employee", "report_date"], name="daily_report_date_uq"
            ),
            models.CheckConstraint(
                condition=Q(status__in=["draft", "submitted"]), name="daily_report_status"
            ),
            models.CheckConstraint(
                condition=Q(status="draft", submitted_at__isnull=True)
                | Q(status="submitted", submitted_at__isnull=False),
                name="daily_report_submission",
            ),
        ]
        indexes = [models.Index(fields=["company", "status", "report_date"])]

    def __str__(self):
        return self.public_id

    def save(self, *args, **kwargs):
        if self.pk and DailyReport.all_companies.filter(pk=self.pk, status="submitted").exists():
            raise AppendOnlyError("Submitted daily reports cannot be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("Daily report history cannot be deleted.")


class ReportItem(TenantModel):
    daily_report = models.ForeignKey(DailyReport, on_delete=models.PROTECT, related_name="items")
    list_kind = models.CharField(max_length=16)
    client_item_id = models.CharField(max_length=512)
    ordinal = models.PositiveSmallIntegerField()
    text = models.CharField(max_length=500)
    task = models.ForeignKey("tasks.Task", on_delete=models.PROTECT, null=True, related_name="+")
    due_date = models.DateField(null=True)

    class Meta:
        db_table = "report_items"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "daily_report", "list_kind", "ordinal"],
                name="report_item_order_uq",
            ),
            models.UniqueConstraint(
                fields=["company", "daily_report", "list_kind", "client_item_id"],
                name="report_item_client_uq",
            ),
            models.CheckConstraint(
                condition=Q(list_kind__in=["done", "upcoming"]), name="report_item_kind"
            ),
            models.CheckConstraint(
                condition=Q(ordinal__gte=1, ordinal__lte=50), name="report_item_ordinal"
            ),
        ]

    def __str__(self):
        return self.client_item_id

    def save(self, *args, **kwargs):
        if DailyReport.all_companies.filter(pk=self.daily_report_id, status="submitted").exists():
            raise AppendOnlyError("Submitted report items cannot be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.daily_report.status == "submitted":
            raise AppendOnlyError("Submitted report items cannot be deleted.")
        return super().delete(*args, **kwargs)


class ReportTimeSnapshot(AppendOnlyTenantModel):
    daily_report = models.OneToOneField(
        DailyReport, on_delete=models.PROTECT, related_name="time_snapshot"
    )
    gross_seconds = models.PositiveIntegerField()
    break_seconds = models.PositiveIntegerField()
    working_seconds = models.PositiveIntegerField()
    meeting_seconds = models.PositiveIntegerField()
    approved_overtime_seconds = models.PositiveIntegerField()
    meetings_snapshot = models.JSONField(default=list)
    breaks_snapshot = models.JSONField(default=list)
    attendance_source_version = models.CharField(max_length=100)
    captured_at = models.DateTimeField()

    class Meta:
        db_table = "report_time_snapshots"
        constraints = [
            models.CheckConstraint(
                condition=Q(working_seconds__lte=models.F("gross_seconds"))
                & Q(meeting_seconds__lte=models.F("working_seconds"))
                & Q(approved_overtime_seconds__lte=10800)
                & Q(approved_overtime_seconds__lte=models.F("working_seconds")),
                name="report_time_bounds",
            ),
        ]

    def __str__(self):
        return str(self.daily_report_id)

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("Report time snapshots cannot be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("Report time snapshots cannot be deleted.")


class PeriodReport(TenantModel, PublicIdMixin):
    """Weekly/monthly summary built from submitted daily reports; frozen once submitted."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    kind = models.CharField(max_length=16)
    period_from = models.DateField()
    period_to = models.DateField()
    name_snapshot = models.CharField(max_length=100)
    username_snapshot = models.CharField(max_length=100)
    role_snapshot = models.CharField(max_length=100)
    source_report_ids = models.JSONField(default=list)
    source_version = models.CharField(max_length=64)
    generated_summary = models.JSONField(default=list)
    edited_summary = models.JSONField(default=list)
    coverage = models.JSONField(default=dict)
    totals = models.JSONField(default=dict)
    reviewed = models.BooleanField(default=False)
    acknowledged_incomplete = models.BooleanField(default=False)
    status = models.CharField(max_length=16, default="draft")
    submitted_at = models.DateTimeField(null=True)
    pdf_metadata = models.JSONField(null=True)

    class Meta:
        db_table = "period_reports"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="period_report_public_uq"
            ),
            models.UniqueConstraint(
                fields=["company", "employee", "kind", "period_from"], name="period_report_uq"
            ),
            models.CheckConstraint(
                condition=Q(kind__in=["weekly", "monthly"]), name="period_report_kind"
            ),
            models.CheckConstraint(
                condition=Q(status="draft", submitted_at__isnull=True)
                | Q(status="submitted", submitted_at__isnull=False),
                name="period_report_submission",
            ),
        ]
        indexes = [models.Index(fields=["company", "status", "period_from"])]

    def __str__(self):
        return self.public_id

    def save(self, *args, **kwargs):
        if self.pk and PeriodReport.all_companies.filter(pk=self.pk, status="submitted").exists():
            raise AppendOnlyError("Submitted period reports cannot be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.status == "submitted":
            raise AppendOnlyError("Submitted period reports cannot be deleted.")
        return super().delete(*args, **kwargs)
