"""`python manage.py sync_stellar [--company SLUG]` — pull Stellar RAMS punches (run from cron).

Uses the client chosen by STELLAR_CLIENT (fake in dev, disabled by default in production).
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from attendance.stellar import get_client
from attendance.sync import sync_company
from core.models import Company


class Command(BaseCommand):
    help = "Import Stellar RAMS punches into attendance records (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument("--company", help="Company slug; default: every active company.")

    def handle(self, *args, **options):
        client = get_client()
        if client is None:
            self.stdout.write("Stellar sync is disabled (STELLAR_CLIENT=disabled); nothing to do.")
            return
        companies = Company.objects.filter(is_active=True).order_by("slug")
        if options["company"]:
            companies = companies.filter(slug=options["company"])
            if not companies.exists():
                raise CommandError(f"No active company with slug {options['company']!r}.")
        for company in companies:
            run = sync_company(company, client, account=settings.STELLAR_ACCOUNT)
            self.stdout.write(
                f"{company.slug}: {run.status} - {run.inserted_count} new, "
                f"{run.duplicate_count} duplicates, {run.unmapped_count} unmapped"
            )
