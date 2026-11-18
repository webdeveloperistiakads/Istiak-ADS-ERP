"""Drain the database job queue (cron: `python manage.py run_jobs --queue=integrations`)."""

import socket
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from attendance.sync_queue import JOB_TYPE, QUEUE, run_sync_job
from core.models import Job

DISPATCH = {JOB_TYPE: run_sync_job}
RETRY_BACKOFF_MINUTES = 5


class Command(BaseCommand):
    help = "Claim and run due jobs. Attendance sync always uses the deterministic fake client."

    def add_arguments(self, parser):
        parser.add_argument("--queue", default=QUEUE, help="Queue name to drain.")
        parser.add_argument("--limit", type=int, default=10, help="Maximum jobs per invocation.")

    @staticmethod
    def _claim(queue: str) -> Job | None:
        with transaction.atomic():
            job = (
                Job.objects.select_for_update(skip_locked=True)
                .filter(queue=queue, reserved_at__isnull=True, available_at__lte=timezone.now())
                .order_by("available_at", "pk")
                .first()
            )
            if job is None:
                return None
            job.reserved_at = timezone.now()
            job.reserved_by = socket.gethostname()[:100]
            job.save(update_fields=["reserved_at", "reserved_by"])
            return job

    @staticmethod
    def _release(job: Job, error: Exception) -> None:
        with transaction.atomic():
            job = Job.objects.select_for_update().get(pk=job.pk)
            job.attempts += 1
            job.reserved_at = None
            job.reserved_by = ""
            delay = RETRY_BACKOFF_MINUTES * job.attempts
            if job.attempts >= job.max_attempts:
                delay = 24 * 60  # park exhausted jobs a day instead of hot-looping
            job.available_at = timezone.now() + timedelta(minutes=delay)
            job.save(update_fields=["attempts", "reserved_at", "reserved_by", "available_at"])

    def handle(self, *, queue, limit, verbosity, **_options):
        done = failed = 0
        while done + failed < limit:
            job = self._claim(queue)
            if job is None:
                break
            handler = DISPATCH.get(job.job_type)
            if handler is None:
                self._release(job, ValueError(f"unknown job_type {job.job_type!r}"))
                failed += 1
                continue
            try:
                handler(job)
            except Exception as exc:
                self._release(job, exc)
                failed += 1
                if verbosity:
                    self.stderr.write(f"Job {job.pk} failed: {type(exc).__name__}")
            else:
                job.delete()
                done += 1
        if verbosity:
            self.stdout.write(f"{queue}: {done} done, {failed} failed")
