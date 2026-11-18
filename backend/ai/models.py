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
