from django.core.management.base import BaseCommand

from ai.services import UNAVAILABLE, summarize_report
from reports.models import DailyReport


class Command(BaseCommand):
    help = "Create AI summaries for submitted daily reports that have none (or changed text)."

    def add_arguments(self, parser):
        parser.add_argument("--report", help="One daily report public id.")
        parser.add_argument("--limit", type=int, default=50)

    def handle(self, *args, report=None, limit=50, **options):
        reports = DailyReport.all_companies.filter(status="submitted").order_by("-report_date")
        if report:
            reports = reports.filter(public_id=report)
        made = missing = 0
        for row in reports[:limit]:
            text = summarize_report(row)
            if text == UNAVAILABLE:
                missing += 1
            else:
                made += 1
            self.stdout.write(f"{row.public_id}: {text}")
        self.stdout.write(f"summaries ready: {made}, not available: {missing}")
