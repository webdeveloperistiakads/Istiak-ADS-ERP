"""`python manage.py sync_stellar --company SLUG` — pull Stellar RAMS punches (run from cron).

--company may be left out only while a single company exists.

Uses the client chosen by STELLAR_CLIENT (fake in dev, disabled by default in production) and
the account/credential saved in Settings, falling back to STELLAR_ACCOUNT/STELLAR_API_KEY.
"""

import tempfile
import time
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from filelock import FileLock, Timeout

from attendance.scheduler import write_scheduler_heartbeat
from attendance.stellar import get_client, saved_credentials, seconds_until_allowed
from attendance.sync import sync_company, sync_fingerprints_for_company
from core.models import Company

# A 5-minute cron arrives a moment before the guard opens; wait that out instead of skipping.
MAX_GUARD_WAIT_SECONDS = 90


class Command(BaseCommand):
    help = "Import Stellar RAMS punches into attendance records (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument("--company", help="Company slug; required if several companies exist.")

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
            self.stdout.write("Stellar is disabled (STELLAR_CLIENT=disabled); nothing to do.")
            return
        if not options["company"] and Company.objects.count() > 1:
            raise CommandError("More than one company exists: pass --company <slug>.")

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

        write_scheduler_heartbeat()  # lets the Fingerprint page see that cron is running
        wait = seconds_until_allowed()
        if 0 < wait <= MAX_GUARD_WAIT_SECONDS:
            time.sleep(wait)

        for company in companies:
            res = sync_fingerprints_for_company(company)
            if res.get("status") == "error":
                self.stdout.write(
                    self.style.WARNING(f"[{company.slug}] Sync warning/error: {res.get('message')}")
                )
            elif res.get("message"):
                self.stdout.write(f"[{company.slug}] {res['message']}")
            else:
                self.stdout.write(
                    self.style.SUCCESS(
                        f"[{company.slug}] Sync succeeded: {res.get('inserted_count', 0)} new, "
                        f"{res.get('duplicate_count', 0)} duplicates, "
                        f"{res.get('unmapped_count', 0)} unmapped"
                    )
                )
