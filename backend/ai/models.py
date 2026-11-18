from django.db import models

from core.models import TenantModel


class ReportSummary(TenantModel):
    """AI summary of one submitted daily report, keyed by the hash of the text that was sent.

    An unchanged report (same hash) is never sent to the AI again.
    """

    daily_report = models.OneToOneField(
        "reports.DailyReport", on_delete=models.PROTECT, related_name="ai_summary"
    )
    source_sha256 = models.CharField(max_length=64)
    model = models.CharField(max_length=100)
    text = models.CharField(max_length=2000)

    class Meta:
        db_table = "ai_report_summaries"

    def __str__(self):
        return str(self.daily_report_id)


class TeamReport(TenantModel):
    period = models.CharField(max_length=8)
    period_from = models.DateField()
    period_to = models.DateField()
    source_sha256 = models.CharField(max_length=64)
    model = models.CharField(max_length=100, blank=True)
    data = models.JSONField(default=dict)

    class Meta:
        db_table = "ai_team_reports"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "period", "period_from"], name="ai_team_period_uq"
            ),
            models.CheckConstraint(
                condition=models.Q(period__in=["weekly", "monthly"]), name="ai_team_period_valid"
            ),
        ]

    def __str__(self):
        return f"{self.period}:{self.period_from}"
