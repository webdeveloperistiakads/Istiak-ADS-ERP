import datetime as dt
import json

from django.core.management.base import BaseCommand, CommandError

from ai.team import generate
from attendance.policy import business_today
from core.models import Company
from core.tenancy import tenant_context
from reports.periods import period_range


class Command(BaseCommand):
    help = "Generate cached AI team reports for the last closed weekly/monthly period (cron-ready)."

    def add_arguments(self, parser):
        parser.add_argument("--period", choices=["weekly", "monthly"], required=True)
        parser.add_argument("--company", help="Company slug; omitted runs all active companies.")
        parser.add_argument("--date", help="A date within a closed period, YYYY-MM-DD.")

    def handle(self, *args, period, company=None, date=None, **options):
        today = business_today()
        try:
            day = (
                dt.date.fromisoformat(date)
                if date
                else period_range(period, today)[0] - dt.timedelta(days=1)
            )
        except ValueError as exc:
            raise CommandError("Use YYYY-MM-DD for --date.") from exc
        first, last = period_range(period, day)
        if last >= today:
            raise CommandError("Choose a closed period.")
        companies = Company.objects.filter(is_active=True)
        if company:
            companies = companies.filter(slug=company)
            if not companies.exists():
                raise CommandError("Active company not found.")
        for tenant in companies.order_by("slug"):
            with tenant_context(tenant):
                report = generate(period, first, last)
                self.stdout.write(json.dumps(report.data, ensure_ascii=False))
