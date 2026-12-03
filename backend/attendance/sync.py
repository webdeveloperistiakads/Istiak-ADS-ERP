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
import logging
import uuid
from typing import Any
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from attendance.models import (
    AttendancePunch,
    AttendanceRecord,
    OvertimeEntry,
    SourceCorrectionFlag,
    StellarSyncState,
    SyncRun,
)
from attendance.policy import (
    business_tz,
    is_late,
    local_time,
    overtime_minutes,
    policy_for,
)
from attendance.stellar import (
    CREDENTIALS_RESULT,
    DISABLED_RESULT,
    AttendanceProvider,
    Punch,
    StellarClient,
    read_last_request,
    stellar_enabled,
)
from core.models import Company
from core.tenancy import tenant_context
from people.models import Employee

logger = logging.getLogger(__name__)

PAGE_SIZE = 500
# Under the 70 minutes Add to Machine accepts, with room for one late cron run.
USER_LIST_REFRESH = dt.timedelta(minutes=55)
DHAKA_TZ = ZoneInfo(getattr(settings, "BUSINESS_TIME_ZONE", "Asia/Dhaka"))


def get_work_date_for_instant(instant: dt.datetime) -> dt.date:
    """Return the logical work date for a punch according to the 4:00 AM rule.

    Punches strictly before 4:00 AM (00:00:00 to 03:59:59) in Dhaka time belong
    to the PREVIOUS calendar day's work session.
    Punches at or after 4:00 AM belong to the current calendar day.
    """
    dhaka_dt = instant.astimezone(DHAKA_TZ)
    if dhaka_dt.hour < 4:
        return dhaka_dt.date() - dt.timedelta(days=1)
    return dhaka_dt.date()


def dedupe_key(
    first: Punch | str, punched_at: dt.datetime | None = None, device_id: str = ""
) -> str:
    if isinstance(first, Punch):
        punch = first
        if punch.event_id:
            raw = f"event|{punch.event_id}"
        else:
            instant = punch.punched_at.astimezone(dt.UTC).isoformat()
            raw = f"hash|{punch.person_id}|{instant}|{punch.direction}|{punch.device_id}"
        return hashlib.sha256(raw.encode()).hexdigest()
    rams_username = str(first).strip()
    instant_iso = punched_at.astimezone(dt.UTC).isoformat() if punched_at else ""
    raw = f"rams|{rams_username}|{instant_iso}|{str(device_id).strip()}"
    return hashlib.sha256(raw.encode()).hexdigest()


def dedupe_punches_for_day(punches: list[AttendancePunch]) -> list[AttendancePunch]:
    """Filter out rapid duplicate punches within 2 minutes (120s) of previous punch."""
    sorted_punches = sorted(punches, key=lambda p: p.punched_at)
    valid: list[AttendancePunch] = []
    for punch in sorted_punches:
        if not valid:
            valid.append(punch)
        else:
            diff_seconds = (punch.punched_at - valid[-1].punched_at).total_seconds()
            if diff_seconds >= 120:
                valid.append(punch)
    return valid


def rederive_attendance_for_day(
    company: Company, employee: Employee, work_date: dt.date
) -> AttendanceRecord | None:
    """Compute Login and Logout for an employee-day from all stored punches.

    - First punch = Login
    - Last punch = Logout (if >1 punch)
    - If 1 punch = Login only, Logout = None ('Still in office')
    - Admin edits (source = 'admin_edit') are NEVER overwritten.
    - Status is evaluated against office_start + grace_minutes.
    - Overtime entry created/updated if checkout past office_end.
    - Locked payroll months and submitted daily reports trigger SourceCorrectionFlag.
    """
    candidate_punches = list(
        AttendancePunch.all_companies.filter(company_id=company.company_id, employee_id=employee.pk)
    )
    day_punches = [
        p for p in candidate_punches if get_work_date_for_instant(p.punched_at) == work_date
    ]

    valid_punches = dedupe_punches_for_day(day_punches)
    if not valid_punches:
        return None

    check_in_punch = valid_punches[0]
    check_out_punch = valid_punches[-1] if len(valid_punches) > 1 else None

    check_in_at = check_in_punch.punched_at
    check_out_at = check_out_punch.punched_at if check_out_punch else None

    record = AttendanceRecord.all_companies.filter(
        company_id=company.company_id, employee_id=employee.pk, work_date=work_date
    ).first()

    # Rule: Never overwrite admin manual edits
    if record is not None and record.source == "admin_edit":
        return record

    from payroll.services import lock_months

    with tenant_context(company):
        month = lock_months(work_date, work_date, allow_finalized=True)[0]
        from reports.models import DailyReport

        report = DailyReport.objects.filter(
            employee_id=employee.pk, report_date=work_date, status="submitted"
        ).first()
        if month.status == "finalized" or report:
            before = (record.check_in_at, record.check_out_at) if record else (None, None)
            after = (check_in_at, check_out_at)
            if before != after:
                identity = f"{employee.pk}:{work_date}"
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
            return record

    policy = policy_for(company.company_id)
    check_in_time = local_time(check_in_at)
    late = is_late(check_in_time, employee.office_start, policy.grace_minutes)
    status = "late" if late else "on_time"

    # Leave or weekly off days keep their special status
    if record is not None and record.status in ("leave", "weekly_off"):
        record.check_in_at = check_in_at
        record.check_out_at = check_out_at
        record.save()
        return record

    if record is None:
        record = AttendanceRecord.all_companies.create(
            company_id=company.company_id,
            employee=employee,
            work_date=work_date,
            check_in_at=check_in_at,
            check_out_at=check_out_at,
            status=status,
            source="fingerprint",
        )
    else:
        record.check_in_at = check_in_at
        record.check_out_at = check_out_at
        record.status = status
        record.source = "fingerprint"
        record.save()

    with tenant_context(company):
        from kpi.services import queue_late_checkin

        queue_late_checkin(record)

    # Automatic overtime detection
    if check_out_at is not None:
        check_out_time = local_time(check_out_at)
        ot_mins = overtime_minutes(employee.office_end, check_out_time)
        if ot_mins > 0:
            ot_entry = OvertimeEntry.all_companies.filter(
                company_id=company.company_id, attendance_record=record
            ).first()
            if ot_entry is None:
                OvertimeEntry.all_companies.create(
                    company_id=company.company_id,
                    public_id=f"ot-{uuid.uuid4().hex[:12]}",
                    employee=employee,
                    attendance_record=record,
                    work_date=work_date,
                    office_end=employee.office_end,
                    check_out=check_out_time,
                    reason="Fingerprint checkout after office hours",
                    status="pending",
                )
            elif ot_entry.status == "pending":
                ot_entry.check_out = check_out_time
                ot_entry.save(update_fields=["check_out"])

    return record


def sync_fingerprints_for_company(
    company: Company,
    client: StellarClient | None = None,
    start_date: dt.date | str | None = None,
    end_date: dt.date | str | None = None,
) -> dict[str, Any]:
    """Execute a pull sync from Stellar RAMS for a single company. Sends at most one request:
    punches, or (about hourly, in place of one punch pull) the machine user list.
    """
    if not stellar_enabled():
        return dict(DISABLED_RESULT)
    if client is None:
        client = StellarClient()

    state, _ = StellarSyncState.all_companies.get_or_create(company_id=company.company_id)

    if not client.is_configured():
        state.last_error = "credentials_not_configured"
        state.last_error_at = timezone.now()
        state.save()
        return dict(CREDENTIALS_RESULT)

    if start_date is None and end_date is None and _user_list_due(state):
        return _user_list_turn(company, client, state)

    tz = ZoneInfo(getattr(settings, "BUSINESS_TIME_ZONE", "Asia/Dhaka"))
    now_dhaka = timezone.now().astimezone(tz).date()
    if start_date is None:
        if state.last_success_at:
            last_date = state.last_success_at.astimezone(tz).date()
            start_date = max(last_date - dt.timedelta(days=1), now_dhaka - dt.timedelta(days=7))
        else:
            start_date = now_dhaka - dt.timedelta(days=7)
    elif isinstance(start_date, str):
        start_date = dt.date.fromisoformat(start_date)

    if end_date is None:
        end_date = now_dhaka
    elif isinstance(end_date, str):
        end_date = dt.date.fromisoformat(end_date)

    # Fetch logs starting from last cursor with rolling multi-day window
    res = client.fetch_log(
        cursor=state.last_cursor,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
    )
    if res.get("status") == "error":
        _record_error(state, res)
        return res

    punches = res.get("punches", [])
    next_cursor = res.get("next_cursor", state.last_cursor)

    employees = list(Employee.all_companies.filter(company_id=company.company_id))
    by_rams: dict[str, Employee] = {}
    for e in employees:
        if e.rams_username:
            by_rams[e.rams_username.strip().lower()] = e
        if e.fingerprint_id:
            by_rams[e.fingerprint_id.strip().lower()] = e

    inserted_count = 0
    duplicate_count = 0
    unmapped_count = 0
    touched_days: set[tuple[int, dt.date]] = set()

    for item in punches:
        rams_username = item["rams_username"].strip()
        punched_at = item["punched_at"]
        device_id = item.get("device_id", "")
        key = dedupe_key(rams_username, punched_at, device_id)

        emp = by_rams.get(rams_username.lower())
        employee_id = emp.pk if emp else None

        try:
            with transaction.atomic():
                AttendancePunch.all_companies.create(
                    company_id=company.company_id,
                    employee_id=employee_id,
                    provider_person_id=rams_username,
                    provider_device_id=device_id,
                    dedupe_key=key,
                    punched_at=punched_at,
                    raw_payload=item.get("raw_payload", {}),
                )
            inserted_count += 1
            if emp is not None:
                if emp.fingerprint_status != "active":
                    emp.fingerprint_status = "active"
                    emp.save(update_fields=["fingerprint_status"])
                w_date = get_work_date_for_instant(punched_at)
                touched_days.add((emp.pk, w_date))
            else:
                unmapped_count += 1
        except IntegrityError:
            duplicate_count += 1
            continue

    emp_map = {e.pk: e for e in employees}
    for emp_id, w_date in touched_days:
        rederive_attendance_for_day(company, emp_map[emp_id], w_date)

    state.last_cursor = next_cursor or state.last_cursor
    if punches:
        state.last_punch_time = max(p["punched_at"] for p in punches)
    state.last_success_at = timezone.now()
    state.last_error = ""
    state.save()

    # People seen in punches appear under Machine Users at once, without another request.
    try:
        with transaction.atomic():
            _add_machine_users_from_punches(company)
    except Exception as exc:
        logger.warning("Failed to add machine users from punches: %s", exc)

    return {
        "status": "succeeded",
        "inserted_count": inserted_count,
        "duplicate_count": duplicate_count,
        "unmapped_count": unmapped_count,
        "cursor": state.last_cursor,
    }


def _record_error(state: StellarSyncState, res: dict[str, Any]) -> None:
    if res.get("error") == "rate_limited":  # waiting our turn is not a sync failure
        return
    state.last_error = res.get("error", "sync_failed")
    state.last_error_at = timezone.now()
    state.save(update_fields=["last_error", "last_error_at", "updated_at"])


def _user_list_due(state: StellarSyncState) -> bool:
    """Only right after a punch pull, so a failing user list can never starve punches."""
    if state.last_success_at is None or read_last_request()[1] != "fetch_log":
        return False
    synced = state.last_user_sync_at
    return synced is None or timezone.now() - synced >= USER_LIST_REFRESH


def _user_list_turn(company: Company, client: StellarClient, state: StellarSyncState) -> dict:
    res = sync_machine_users_for_company(company, client=client, force=True)
    if res.get("status") == "error":
        _record_error(state, res)
        return res
    state.last_error = ""
    state.save(update_fields=["last_error", "updated_at"])
    return {
        "status": "succeeded",
        "inserted_count": 0,
        "duplicate_count": 0,
        "unmapped_count": 0,
        "cursor": state.last_cursor,
        "message": f"Machine user list refreshed ({res['count']} users). "
        "Punches are fetched on the next sync.",
    }


def _employees_by_machine_id(company: Company) -> dict[str, Employee]:
    result: dict[str, Employee] = {}
    for emp in Employee.all_companies.filter(company_id=company.company_id):
        if emp.rams_username:
            result[emp.rams_username.strip().lower()] = emp
        if emp.fingerprint_id:
            result[emp.fingerprint_id.strip().lower()] = emp
    return result


def _punch_meta(company: Company) -> dict[str, dict[str, Any]]:
    """Latest punch details per registration ID (lower case)."""
    meta: dict[str, dict[str, Any]] = {}
    for p in AttendancePunch.all_companies.filter(company_id=company.company_id).order_by(
        "-punched_at"
    ):
        reg = p.provider_person_id.strip().lower()
        if reg not in meta:
            raw = p.raw_payload if isinstance(p.raw_payload, dict) else {}
            meta[reg] = {
                "registration_id": p.provider_person_id,
                "name": str(raw.get("user_name") or raw.get("name") or "").strip(),
                "department": str(raw.get("department") or raw.get("dept_name") or "").strip(),
                "device_id": p.provider_device_id,
                "last_seen_at": p.punched_at,
            }
    return meta


def _add_machine_users_from_punches(company: Company) -> int:
    """Make sure every registration ID seen in stored punches has a MachineUser row."""
    from attendance.models import MachineUser

    existing = {
        r.lower()
        for r in MachineUser.all_companies.filter(company_id=company.company_id).values_list(
            "registration_id", flat=True
        )
    }
    employees = _employees_by_machine_id(company)
    added = 0
    for reg_lower, meta in _punch_meta(company).items():
        if reg_lower in existing:
            continue
        MachineUser.all_companies.create(
            company_id=company.company_id,
            registration_id=meta["registration_id"],
            name_on_machine=meta["name"],
            department=meta["department"],
            device_id=meta["device_id"],
            last_seen_at=meta["last_seen_at"],
            employee=employees.get(reg_lower),
        )
        added += 1
    return added


def sync_machine_users_for_company(
    company: Company, client: StellarClient | None = None, force: bool = False
) -> dict[str, Any]:
    """Sync enrolled machine users from Stellar RAMS to the MachineUser table."""
    from attendance.models import MachineUser

    if client is None:
        client = StellarClient()

    if not client.is_configured():
        return {
            "status": "error",
            "error": "credentials_not_configured",
            "message": "Stellar RAMS credentials not configured or set to REPLACE_ME.",
        }

    state, _ = StellarSyncState.all_companies.get_or_create(company=company)
    now = timezone.now()
    if not force and state.last_user_sync_at:
        if now - state.last_user_sync_at < dt.timedelta(hours=1):
            return {"status": "skipped", "message": "Machine users synced recently (< 1h ago)."}

    res = client.fetch_user_list()
    if res.get("status") == "error":
        return res

    users_data = res.get("users", [])
    emp_by_rams = _employees_by_machine_id(company)
    punch_meta = _punch_meta(company)

    synced_count = 0
    with transaction.atomic():
        for item in users_data:
            reg_id = item["registration_id"]
            meta = punch_meta.get(reg_id.lower(), {})
            MachineUser.all_companies.update_or_create(
                company_id=company.company_id,
                registration_id=reg_id,
                defaults={
                    "name_on_machine": item["name_on_machine"],
                    "department": item["department"] or meta.get("department", ""),
                    "phone": item.get("phone", ""),
                    "device_id": meta.get("device_id", ""),
                    "last_seen_at": meta.get("last_seen_at"),
                    "employee": emp_by_rams.get(reg_id.lower()),
                },
            )
            synced_count += 1

        # Ensure any registration ID seen in punches is also represented
        synced_count += _add_machine_users_from_punches(company)

        # An empty list proves nothing about who is enrolled, so it does not count as fresh.
        if users_data:
            state.last_user_sync_at = now
            state.save(update_fields=["last_user_sync_at"])

    return {"status": "success", "count": synced_count}


def link_employee_rams_username(
    company: Company, employee: Employee, rams_username: str
) -> Employee:
    """Link an employee to a RAMS username and retroactively associate past unmatched punches."""
    from attendance.models import MachineUser

    cleaned = str(rams_username).strip()
    employee.rams_username = cleaned
    employee.fingerprint_id = cleaned
    employee.fingerprint_status = "active"

    # Retroactively link unassigned punches
    unmatched = AttendancePunch.all_companies.filter(
        company_id=company.company_id,
        employee__isnull=True,
        provider_person_id__iexact=cleaned,
    )
    linked_count = unmatched.count()
    if linked_count > 0:
        unmatched.update(employee=employee)

    employee.save()
    employee.linked_punches = linked_count

    # Also link MachineUser record if exists
    MachineUser.all_companies.filter(
        company_id=company.company_id, registration_id__iexact=cleaned
    ).update(employee=employee)

    # Rederive all work dates for newly linked punches
    if linked_count > 0:
        dates = {
            get_work_date_for_instant(p.punched_at)
            for p in AttendancePunch.all_companies.filter(
                company_id=company.company_id, employee_id=employee.pk
            )
        }
        for d in dates:
            rederive_attendance_for_day(company, employee, d)

    return employee


def unlink_employee_rams_username(company: Company, employee: Employee) -> Employee:
    """Delete the app-side biometric mapping only. Never contacts RAMS or the device.

    Stored punches and attendance records are left exactly as they are.
    """
    from attendance.models import MachineUser

    with transaction.atomic():
        MachineUser.all_companies.filter(
            company_id=company.company_id, employee_id=employee.pk
        ).update(employee=None)
        employee.rams_username = ""
        employee.fingerprint_id = ""
        employee.fingerprint_status = "not_linked"
        employee.save(
            update_fields=["rams_username", "fingerprint_id", "fingerprint_status", "updated_at"]
        )
    return employee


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
