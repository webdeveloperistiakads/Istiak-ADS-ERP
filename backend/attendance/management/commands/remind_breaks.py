"""Cron (every few minutes): one "still on break" notice per break running over an hour."""

from django.core.management.base import BaseCommand

from attendance.breaks import remind_long_breaks
from core.models import Company
from core.tenancy import tenant_context


class Command(BaseCommand):
    help = "Notify employees whose break has run for over an hour (once per break)."

    def add_arguments(self, parser):
        parser.add_argument("--company", help="Company slug; defaults to active companies.")

    def handle(self, *args, **options):
        companies = Company.objects.filter(is_active=True).order_by("slug")
        if options["company"]:
            companies = companies.filter(slug=options["company"])
        for company in companies:
            with tenant_context(company):
                self.stdout.write(f"{company.slug}: {remind_long_breaks()} break reminders")
