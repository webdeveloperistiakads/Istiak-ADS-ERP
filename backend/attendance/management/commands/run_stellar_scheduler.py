"""`python manage.py run_stellar_scheduler` — local 5-minute auto-sync loop for Windows dev."""

import datetime as dt
import time

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.utils import timezone

from attendance.scheduler import (
    DEFAULT_SYNC_INTERVAL_SECONDS,
    clear_scheduler_heartbeat,
    write_scheduler_heartbeat,
)


class Command(BaseCommand):
    help = "Run sync_stellar on a repeating interval (default 300s / 5 minutes) for local dev."

    def add_arguments(self, parser):
        parser.add_argument(
            "--interval",
            type=int,
            default=DEFAULT_SYNC_INTERVAL_SECONDS,
            help="Seconds between sync runs (default: 300).",
        )
        parser.add_argument("--company", help="Optional company slug to sync.")
        parser.add_argument(
            "--once",
            action="store_true",
            help="Run a single cycle and exit (for testing).",
        )

    def handle(self, *args, **options):
        interval = max(60, int(options["interval"] or DEFAULT_SYNC_INTERVAL_SECONDS))
        company = options.get("company")
        once = bool(options.get("once"))

        self.stdout.write(
            self.style.SUCCESS(
                f"Starting Stellar local auto-sync scheduler (every {interval}s). "
                "Press Ctrl+C to stop."
            )
        )
        try:
            while True:
                next_at = timezone.now() + dt.timedelta(seconds=interval)
                write_scheduler_heartbeat(interval_seconds=interval, next_sync_at=next_at)
                try:
                    kwargs = {"company": company} if company else {}
                    call_command("sync_stellar", stdout=self.stdout, **kwargs)
                except Exception as exc:
                    self.stderr.write(f"Scheduler sync error: {exc}")

                if once:
                    break

                # Sleep in 1s chunks so Ctrl+C stops promptly and heartbeat stays fresh
                remaining = interval
                while remaining > 0:
                    time.sleep(min(1, remaining))
                    remaining -= 1
                    if remaining % 30 == 0:
                        write_scheduler_heartbeat(interval_seconds=interval, next_sync_at=next_at)
        except KeyboardInterrupt:
            self.stdout.write("Stopping Stellar scheduler.")
        finally:
            clear_scheduler_heartbeat()
