import datetime as dt

from django.core.management.base import BaseCommand, CommandError

from attendance.policy import business_today
from core.models import Company
from core.tenancy import tenant_context
from people.models import Employee
from reports.periods import auto_draft, period_range


class Command(BaseCommand):
    help = "Run daily: weekly drafts on Monday, monthly drafts on the 1st (Asia/Dhaka)."

    def add_arguments(self, parser):
        parser.add_argument("--date", help="Override run date, YYYY-MM-DD, for backfill/testing.")
        parser.add_argument("--company", help="Optional company slug.")

    def handle(self, *args, date=None, company=None, **options):
        try:
            day = dt.date.fromisoformat(date) if date else business_today()
        except ValueError as exc:
            raise CommandError("Use YYYY-MM-DD for --date.") from exc
        if day > business_today():
            raise CommandError("Run date must not be in the future.")
        kinds = (["weekly"] if day.weekday() == 0 else []) + (["monthly"] if day.day == 1 else [])
        companies = Company.objects.filter(is_active=True)
        if company:
            companies = companies.filter(slug=company)
            if not companies.exists():
                raise CommandError("Active company not found.")
        made = 0
        for tenant in companies.order_by("slug"):
            with tenant_context(tenant):
                employees = Employee.objects.filter(
                    status="active", user__is_active=True, joining_date__lt=day
                ).select_related("user", "job_role")
                for kind in kinds:
                    first, last = period_range(kind, day - dt.timedelta(days=1))
                    for employee in employees:
                        if employee.joining_date <= last:
                            made += auto_draft(employee, kind, first, last)
        self.stdout.write(f"Drafts created: {made}")
