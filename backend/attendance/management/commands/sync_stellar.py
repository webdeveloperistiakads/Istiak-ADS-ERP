"""`python manage.py sync_stellar [--company SLUG]` — pull Stellar RAMS punches (run from cron).

Uses the client chosen by STELLAR_CLIENT (fake in dev, disabled by default in production) and
the account/credential saved in Settings, falling back to STELLAR_ACCOUNT/STELLAR_API_KEY.
"""

import tempfile
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from filelock import FileLock, Timeout

from attendance.stellar import get_client, saved_credentials
from attendance.sync import sync_company, sync_fingerprints_for_company
from core.models import Company


class Command(BaseCommand):
    help = "Import Stellar RAMS punches into attendance records (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument("--company", help="Company slug; default: every active company.")

    def handle(self, *args, **options):
        lock_path = Path(tempfile.gettempdir()) / "stellar_sync.lock"
        lock = FileLock(lock_path, timeout=0)

        try:
            with lock:
                self._execute_sync(options)
        except Timeout:
            self.stdout.write("Stellar sync is already running; skipping.")
            return

    def _execute_sync(self, options):
        kind = getattr(settings, "STELLAR_CLIENT", "fake")
        if kind == "disabled":
            self.stdout.write("Stellar sync is disabled (STELLAR_CLIENT=disabled); nothing to do.")
            return

        companies = Company.objects.filter(is_active=True).order_by("slug")
        if options["company"]:
            companies = companies.filter(slug=options["company"])
            if not companies.exists():
                raise CommandError(f"No active company with slug {options['company']!r}.")

        if kind == "fake":
            client = get_client()
            for company in companies:
                account, api_key = saved_credentials(company)
                company_client = get_client(account=account, api_key=api_key) if api_key else client
                run = sync_company(
                    company,
                    company_client,
                    account=account or getattr(settings, "STELLAR_ACCOUNT", ""),
                )
                self.stdout.write(
                    f"{company.slug}: {run.status} - {run.inserted_count} new, "
                    f"{run.duplicate_count} duplicates, {run.unmapped_count} unmapped"
                )
            return

        for company in companies:
            res = sync_fingerprints_for_company(company)
            if res.get("status") == "error":
                self.stdout.write(
                    self.style.WARNING(f"[{company.slug}] Sync warning/error: {res.get('message')}")
                )
            else:
                self.stdout.write(
                    self.style.SUCCESS(
                        f"[{company.slug}] Sync succeeded: {res.get('inserted_count', 0)} new, "
                        f"{res.get('duplicate_count', 0)} duplicates, "
                        f"{res.get('unmapped_count', 0)} unmapped"
                    )
                )
