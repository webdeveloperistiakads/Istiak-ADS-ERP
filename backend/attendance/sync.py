"""Import provider punches into attendance_punches and derive attendance records.

- Dedupe: provider event ID when present, else a hash of person/instant/direction/device.
  Re-running a sync never creates duplicate punches or records.
- Mapping: provider person ID = employee fingerprint ID in the same company. Unmapped punches
  are stored and counted, never guessed.
- Derivation per employee-day (Dhaka date): earliest punch = check-in, latest = check-out
  when there is more than one punch; a single punch leaves the day open (no fabricated
  check-out). Leave/weekly-off records are left alone.
- The cursor only advances after a page is stored.
"""

import datetime as dt
import hashlib
import uuid

from django.db import IntegrityError, transaction
from django.utils import timezone

from attendance.models import AttendancePunch, AttendanceRecord, SyncRun
from attendance.policy import business_tz
from attendance.stellar import AttendanceProvider, Punch
from core.models import Company
from core.tenancy import tenant_context
from people.models import Employee

PAGE_SIZE = 500


def dedupe_key(punch: Punch) -> str:
    if punch.event_id:
        raw = f"event|{punch.event_id}"
    else:
        instant = punch.punched_at.astimezone(dt.UTC).isoformat()
        raw = f"hash|{punch.person_id}|{instant}|{punch.direction}|{punch.device_id}"
    return hashlib.sha256(raw.encode()).hexdigest()


def _last_cursor(company: Company, provider: str) -> str:
    run = (
        SyncRun.all_companies.filter(
            company_id=company.company_id, provider=provider, status="succeeded"
        )
        .order_by("-started_at", "-pk")
        .first()
    )
    return run.cursor_after if run else ""


def _rederive(company: Company, days: set) -> None:
    """Recompute check-in/out for each touched (employee, local date) from all its punches."""
    tz = business_tz()
    for employee_id, day in sorted(days):
        punches = sorted(
            p.punched_at
            for p in AttendancePunch.all_companies.filter(
                company_id=company.company_id, employee_id=employee_id
            )
            if p.punched_at.astimezone(tz).date() == day
        )
        record = AttendanceRecord.all_companies.filter(
            company_id=company.company_id, employee_id=employee_id, work_date=day
        ).first()
        check_in = punches[0]
        check_out = punches[-1] if len(punches) > 1 else None
        from attendance.models import SourceCorrectionFlag
        from payroll.services import lock_months

        with tenant_context(company):
            month = lock_months(day, day, allow_finalized=True)[0]
            from reports.models import DailyReport

            report = DailyReport.objects.filter(
                employee_id=employee_id, report_date=day, status="submitted"
            ).first()
            if month.status == "finalized" or report:
                before = (record.check_in_at, record.check_out_at) if record else (None, None)
                after = (check_in, check_out)
                if before != after:
                    identity = f"{employee_id}:{day}"
                    scope = hashlib.sha256(
                        f"attendance:{identity}:{month.pk}:{report.pk if report else None}".encode()
                    ).hexdigest()
                    SourceCorrectionFlag.objects.get_or_create(
                        scope_key=scope,
                        new_hash=hashlib.sha256(str(after).encode()).hexdigest(),
                        defaults={
                            "company_id": company.pk,
                            "source_public_id": identity,
                            "payroll_month": month,
                            "report": report,
                            "old_hash": hashlib.sha256(str(before).encode()).hexdigest(),
                        },
                    )
                continue
        if record is not None and record.status in ("leave", "weekly_off"):
            continue
        if record is None:
            AttendanceRecord.all_companies.create(
                company_id=company.company_id,
                employee_id=employee_id,
                work_date=day,
                status="on_time",
                check_in_at=check_in,
                check_out_at=check_out,
                source="provider",
            )
        else:
            record.status = "on_time"  # punched; on_time/late is derived on read
            record.check_in_at, record.check_out_at, record.source = check_in, check_out, "provider"
            record.save()
        with tenant_context(company):
            from kpi.services import queue_late_checkin

            queue_late_checkin(AttendanceRecord.objects.get(employee_id=employee_id, work_date=day))


def sync_company(
    company: Company,
    client: AttendanceProvider,
    *,
    account: str = "",
    run: SyncRun | None = None,
) -> SyncRun:
    """Import one page-at-a-time sync. `run` is supplied by the queued-job path; the
    direct/command path still creates its own run exactly as before.
    """

    with transaction.atomic():
        # One sync at a time per company: lock the company row.
        Company.objects.select_for_update().get(pk=company.pk)
        cursor = _last_cursor(company, client.name)
        if run is None:
            run = SyncRun.all_companies.create(
                company_id=company.company_id,
                public_id=f"sync-{uuid.uuid4().hex[:12]}",
                provider=client.name,
                cursor_before=cursor,
                cursor_after=cursor,
                started_at=timezone.now(),
            )
        else:
            run.provider = client.name
            run.status = "running"
            run.cursor_before, run.cursor_after = cursor, cursor
            run.started_at = timezone.now()
            run.finished_at = None
            run.inserted_count = run.duplicate_count = run.unmapped_count = 0
            run.safe_error_code = ""
            run.save()
    by_fingerprint = {
        e.fingerprint_id: e.pk
        for e in Employee.all_companies.filter(company_id=company.company_id).exclude(
            fingerprint_id=""
        )
    }
    tz = business_tz()
    try:
        while True:
            page = client.fetch_punches(account=account, cursor=cursor, limit=PAGE_SIZE)
            touched: set = set()
            with transaction.atomic():
                Company.objects.select_for_update().get(pk=company.pk)
                for punch in page.punches:
                    employee_id = by_fingerprint.get(punch.person_id)
                    try:
                        with transaction.atomic():
                            AttendancePunch.all_companies.create(
                                company_id=company.company_id,
                                sync_run=run,
                                employee_id=employee_id,
                                provider_person_id=punch.person_id,
                                provider_event_id=punch.event_id,
                                provider_device_id=punch.device_id,
                                direction=punch.direction,
                                dedupe_key=dedupe_key(punch),
                                punched_at=punch.punched_at,
                            )
                    except IntegrityError:
                        run.duplicate_count += 1
                        continue
                    run.inserted_count += 1
                    if employee_id is None:
                        run.unmapped_count += 1
                    else:
                        touched.add((employee_id, punch.punched_at.astimezone(tz).date()))
                _rederive(company, touched)
                cursor = page.next_cursor
                run.cursor_after = cursor
                run.save()
            if not page.has_more:
                break
        run.status = "succeeded"
    except Exception as exc:  # recorded safely, then re-raised for the command's exit code
        run.status, run.safe_error_code = "failed", type(exc).__name__[:80]
        run.finished_at = timezone.now()
        run.save()
        raise
    run.finished_at = timezone.now()
    run.save()
    return run
