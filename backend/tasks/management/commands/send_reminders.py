"""Management command to dispatch task deadline and meeting reminders."""

from django.core.management.base import BaseCommand

from tasks.reminders import check_all_company_reminders


class Command(BaseCommand):
    help = "Check and dispatch approaching task deadlines and today's meeting reminders."

    def add_arguments(self, parser):
        parser.add_argument(
            "--company-id",
            type=int,
            default=None,
            help="Optional company ID to restrict reminder checks.",
        )

    def handle(self, *args, **options):
        company_id = options.get("company_id")
        self.stdout.write("Checking approaching deadlines and scheduled meetings...")
        count = check_all_company_reminders(company_id=company_id)
        self.stdout.write(
            self.style.SUCCESS(f"Dispatched/verified {count} reminders successfully.")
        )
