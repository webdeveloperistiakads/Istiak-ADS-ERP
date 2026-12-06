"""Delete Istiak AI attachments older than 30 days (or --days N)."""

from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone

from assistant.attachments import delete_attachment_file
from assistant.models import Attachment


class Command(BaseCommand):
    help = "Delete Istiak AI image/video attachments older than N days (default: 30)."

    def add_arguments(self, parser):
        default_days = getattr(settings, "IRIS_ATTACHMENT_RETENTION_DAYS", 30)
        parser.add_argument("--days", type=int, default=default_days)

    def handle(self, *args, **options):
        days = max(1, options["days"])
        cutoff = timezone.now() - timedelta(days=days)
        qs = Attachment.all_companies.filter(created_at__lt=cutoff)
        count = 0
        for attachment in qs.iterator():
            delete_attachment_file(attachment)
            attachment.delete()
            count += 1
        self.stdout.write(
            self.style.SUCCESS(f"Deleted {count} Istiak AI attachment(s) older than {days} days.")
        )
