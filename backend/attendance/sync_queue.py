"""Queued attendance sync: one active integration job per company, fake client only.

The API only enqueues a `SyncRun` and returns its receipt. `run_jobs` claims the
`Job`, marks the run running and calls `sync_company` with the deterministic fake
client. No code path here can reach the unconfirmed RAMS cloud API.
"""

import uuid
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from attendance.models import SyncRun
from attendance.stellar import FakeStellarClient, get_fake_client
from attendance.sync import sync_company
from core.models import Company, Job
from core.tenancy import tenant_context

ACTIVE_STATUSES = ("queued", "running")
STALE_MINUTES = 10
JOB_TYPE = "attendance.sync"
QUEUE = "integrations"


@transaction.atomic
def enqueue_sync(
    company: Company, *, actor=None, account: str = "", request_key: str = ""
) -> SyncRun:
    """Return the existing receipt when one is active or the key replays, else queue a run."""

    Company.objects.select_for_update().get(pk=company.pk)
    if request_key:
        replay = (
            SyncRun.all_companies.filter(company=company, request_key=request_key)
            .order_by("-created_at")
            .first()
        )
        if replay is not None:
            return replay

    active = (
        SyncRun.all_companies.filter(company=company, status__in=ACTIVE_STATUSES)
        .order_by("-created_at")
        .first()
    )
    if active is not None:
        stale = active.status == "queued" and active.created_at < timezone.now() - timedelta(
            minutes=STALE_MINUTES
        )
        if not stale:
            return active
        active.status, active.safe_error_code = "failed", "QueueExpired"
        active.finished_at = timezone.now()
        active.save(update_fields=["status", "safe_error_code", "finished_at", "updated_at"])

    run = SyncRun.all_companies.create(
        company=company,
        public_id=f"sync-{uuid.uuid4().hex[:12]}",
        provider=FakeStellarClient.name,
        status="queued",
        cursor_before="",
        cursor_after="",
        started_at=timezone.now(),
        requested_by=actor,
        request_key=request_key,
    )
    Job.objects.create(
        company=company,
        queue=QUEUE,
        job_type=JOB_TYPE,
        payload={"runId": run.public_id, "account": account},
    )
    return run


def run_sync_job(job: Job) -> None:
    """Execute one claimed sync job against the fake provider."""

    if job.company_id is None:
        raise ValueError("Attendance sync jobs need a company.")
    run = SyncRun.all_companies.get(company=job.company, public_id=job.payload["runId"])
    if run.status != "queued":  # replay after a stale/duplicated reservation
        return
    if settings.STELLAR_CLIENT != "fake":  # never import test punches into real data
        run.status, run.safe_error_code = "failed", "FakeSyncDisabled"
        run.finished_at = timezone.now()
        run.save(update_fields=["status", "safe_error_code", "finished_at", "updated_at"])
        return
    with tenant_context(job.company):
        sync_company(
            job.company,
            get_fake_client(),
            account=job.payload.get("account", ""),
            run=run,
        )
