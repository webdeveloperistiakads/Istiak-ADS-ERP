"""Read-only aggregates: admin DashboardData and employee MyData. Every number comes from the
owning app's service or DTO; nothing here recalculates attendance, salary or points."""

import datetime as dt

from django.conf import settings as django_settings
from django.utils import timezone

from accounts.models import TotpCredential
from accounts.twofactor import backup_code_status
from ai import productivity
from ai.services import stored_summary
from ai.team import stored_reports
from attendance.leave import iso_utc, scheduled
from attendance.models import OvertimeEntry
from attendance.policy import business_today, business_tz, overtime_minutes
from attendance.scheduler import STALE_SYNC_MINUTES
from attendance.views import records_for, today_statuses
from complaints import services as complaints
from complaints.models import Complaint, ComplaintDraft
from core.errors import ContractError
from core.models import Company, CompanySettings
from kpi.models import KpiRule
from kpi.services import kpi_leaderboard, point_dto, points_qs
from notifications.views import when
from payroll.dto import increment_dto
from payroll.models import SalaryIncrement
from payroll.services import breakdown, policy_dto, salary_history
from people.dto import department_dto, employee_dto, number
from people.models import Department, Employee
from reports.dto import report_dto
from reports.models import DailyReport
from tasks.models import Task
from tasks.views import task_dto

CHART_DAYS = 30
SALARY_HISTORY_MONTHS = 4
PERIODS = ("weekly", "monthly", "all")


def employees():
    return list(
        Employee.objects.select_related("user", "department", "job_role", "reports_to").order_by(
            "employee_code"
        )
    )


def attendance_days(staff, today, count):
    """AttendanceDay[] ending today: recorded days only, weekly-off rows dropped."""
    first = today - dt.timedelta(days=count - 1)
    rows = records_for(staff, first, today)
    days = []
    for offset in range(count):
        day = first + dt.timedelta(days=offset)
        days.append(
            {
                "date": day.isoformat(),
                "weeklyOff": bool(staff) and not any(scheduled(e, day) for e in staff),
                "records": [
                    {"employeeId": r["employeeId"], "status": r["status"]}
                    for r in rows
                    if r["date"] == day.isoformat() and r["status"] != "weekly_off"
                ],
            }
        )
    return days


def counts(day):
    present = sum(r["status"] in ("on_time", "late") for r in day["records"])
    return present, sum(r["status"] == "late" for r in day["records"])


def overtime_rows(first, last):
    return list(
        OvertimeEntry.objects.filter(work_date__range=(first, last))
        .select_related("employee")
        .order_by("work_date", "employee__employee_code", "public_id")
    )


def overtime_total(rows):
    return sum(overtime_minutes(r.office_end, r.check_out) for r in rows)


def open_tasks():
    return Task.objects.filter(deleted_at__isnull=True).exclude(status__in=("done", "declined"))


def task_trend(today):
    """Open now minus open at the end of yesterday (created by then, not completed by then)."""
    yesterday = today - dt.timedelta(days=1)
    tasks = Task.objects.filter(deleted_at__isnull=True)
    was_open = sum(
        local(t.created_at) <= yesterday and (not t.completed_date or t.completed_date > yesterday)
        for t in tasks
    )
    return open_tasks().count() - was_open


def business_iso(instant):
    """`YYYY-MM-DDTHH:mm+06:00`: the business-calendar date and time, with its offset."""
    return instant.astimezone(business_tz()).isoformat(timespec="minutes")


def local(instant):
    return instant.astimezone(business_tz()).date()


def admin_dashboard():
    today, now, staff = business_today(), timezone.now(), employees()
    month = today.strftime("%Y-%m")
    policy = policy_dto()
    attendance = attendance_days(staff, today, CHART_DAYS)
    (present, late), (was_present, was_late) = counts(attendance[-1]), counts(attendance[-2])
    has_yesterday = bool(attendance[-2]["records"])
    week = overtime_rows(today - dt.timedelta(days=6), today)
    previous = overtime_rows(today - dt.timedelta(days=13), today - dt.timedelta(days=7))
    pending = open_tasks()
    summaries = []
    for employee in staff:
        try:
            row = breakdown(employee, month, policy=policy)
        except ContractError:
            continue
        summaries.append(
            {
                "employeeId": employee.employee_code,
                "month": month,
                "pointsEarned": row["pointsEarned"],
                "pointsDeducted": row["pointsDeducted"],
                "lateDays": row["lateDays"],
            }
        )
    directory = complaints.accounts()
    return {
        "trends": {
            "present": present - was_present if has_yesterday else None,
            "late": late - was_late if has_yesterday else None,
            "overtimeMinutes": overtime_total(week) - overtime_total(previous)
            if previous
            else None,
            "pending": task_trend(today),
        },
        "taskTotals": {
            "pending": pending.count(),
            "overdue": pending.exclude(status__in=("pending_activation", "not_started"))
            .filter(due_date__isnull=False, due_date__lt=today)
            .count(),
            "dueWeek": pending.filter(
                due_date__range=(today, today + dt.timedelta(days=6))
            ).count(),
        },
        "attendance": attendance,
        "summaries": summaries,
        "overtime": [
            {
                "employeeId": r.employee.employee_code,
                "minutes": overtime_minutes(r.office_end, r.check_out),
                "pending": r.status == "pending",
            }
            for r in week
        ],
        "tasks": [
            {
                "id": t.public_id,
                "employeeId": t.employee.employee_code,
                "title": t.title,
                "when": when(t.updated_at, now),
                "due": t.due_date.isoformat() if t.due_date else "",
                "status": t.status,
            }
            for t in pending.select_related("employee").order_by("due_date", "public_id")[:12]
        ],
        "activity": [
            {
                "employeeId": p["employeeId"],
                "points": p["points"],
                "reason": p["reason"],
                "when": p.get("time") if p["date"] == today.isoformat() else p["date"],
            }
            for p in (point_dto(row) for row in points_qs()[:6])
        ],
        "complaints": [
            {
                **(
                    {"employeeId": complaints.account_id(c.author, directory)}
                    if c.author_id
                    else {}
                ),
                "title": c.title,
                "when": when(c.raised_at, now),
                "status": c.resolution,
            }
            for c in Complaint.objects.select_related("author").order_by(
                "-raised_at", "-public_id"
            )[:5]
        ],
    }


def security(user):
    totp = TotpCredential.objects.filter(user=user, confirmed_at__isnull=False).first()
    usable, expires_at, expired = backup_code_status(user)
    body = {
        "backupCodesLeft": usable,
        "passwordChangedOn": local(user.password_changed_at or user.created_at).isoformat(),
        "authenticatorDevice": "Authenticator app" if totp else "",
    }
    if user.last_login:
        body["lastLogin"] = iso_utc(user.last_login)
    if totp:
        body["twoFactorSetOn"] = local(totp.confirmed_at).isoformat()
    if expires_at:
        body["backupCodesExpireAt"] = business_iso(expires_at)
        body["backupCodesExpired"] = expired
    return body


def month_starts(today, count):
    first = today.replace(day=1)
    months = []
    for _ in range(count):
        months.append(first)
        first = (first - dt.timedelta(days=1)).replace(day=1)
    return list(reversed(months))


def my_data(user):
    today, staff = business_today(), employees()
    me = next((e for e in staff if e.user_id == user.pk), None)
    if me is None:
        raise ContractError(404, "not_found")
    company = Company.objects.get(pk=me.company_id)
    policy = policy_dto()
    two_factor = TotpCredential.objects.filter(user=user, confirmed_at__isnull=False).exists()
    office = CompanySettings.objects.first()
    payroll = []
    for first in month_starts(today, SALARY_HISTORY_MONTHS):
        month = first.strftime("%Y-%m")
        if first.replace(day=28) < me.joining_date.replace(day=1):
            continue
        try:
            salary = breakdown(me, month, policy=policy)
            payroll.append({**{k: number(v) for k, v in salary.items()}, "month": month})
        except ContractError:
            continue
    directory = complaints.accounts()
    early = (
        KpiRule.objects.filter(condition="hours_early", enabled=True, archived_at__isnull=True)
        .order_by("public_id")
        .first()
    )
    draft = ComplaintDraft.objects.filter(user=user).first()
    return {
        "employee": employee_dto(
            me, two_factor_on=two_factor, today=today_statuses([me]).get(me.pk)
        ),
        "roleName": me.job_role.name,
        "departments": [
            department_dto(d)
            for d in Department.objects.select_related("lead_employee").order_by("public_id")
        ],
        "settings": {
            "name": company.name,
            "timezone": company.timezone or django_settings.BUSINESS_TIME_ZONE,
            "currency": company.currency,
            "officeStart": local_hhmm(office.office_start if office else dt.time(10)),
            "officeEnd": local_hhmm(office.office_end if office else dt.time(19)),
            "pointValue": policy["pointValue"],
            "latesPerDeduction": policy["latesPerDeduction"],
            "salaryDayDivisor": policy["salaryDayDivisor"],
            "graceMinutes": policy["graceMinutes"],
        },
        "tasks": [
            task_dto(t)
            for t in Task.objects.filter(employee=me, deleted_at__isnull=True)
            .select_related("employee", "created_by")
            .order_by("due_date", "public_id")
        ],
        "attendance": records_for([me], me.joining_date, today),
        "points": [point_dto(p) for p in points_qs().filter(employee=me)],
        "payroll": payroll,
        "salaryHistory": salary_history(me, admin=False),
        "increments": [
            increment_dto(r)
            for r in SalaryIncrement.objects.filter(employee=me, employee__salary_migrated=False)
            .select_related("employee")
            .order_by("effective_date", "public_id")
        ],
        "reports": [
            report_dto(r)
            for r in DailyReport.objects.filter(employee=me)
            .select_related("employee", "time_snapshot")
            .order_by("-report_date", "public_id")
        ],
        "complaints": [
            complaints.public_dto(c, user, directory)
            for c in Complaint.objects.select_related("author").order_by("-raised_at", "-public_id")
        ],
        "complaintDraft": complaints.draft_dto(draft),
        "colleagues": [
            {
                "id": e.employee_code,
                "fullName": e.user.full_name,
                "departmentId": e.department.public_id,
                "avatarTone": e.user.avatar_tone,
            }
            for e in staff
            if e.pk != me.pk
        ],
        "leaderboard": {
            "kpi": {period: kpi_leaderboard(period, today) for period in PERIODS},
            "productivity": {period: productivity.leaderboard(period, today) for period in PERIODS},
        },
        "earlyTaskRule": {"hours": number(early.threshold), "points": early.points}
        if early
        else None,
        "security": security(user),
    }


def local_hhmm(value):
    return value.strftime("%H:%M")


def legacy_report_dto(report):
    """AdminData.reports row (contract `DailyReport`): submitted report plus its stored AI
    summary. PDFs stay in the browser, so there are no server pages or file size."""
    return {
        "id": report.public_id,
        "employeeId": report.employee.employee_code,
        "date": report.report_date.isoformat(),
        "submittedAt": iso_utc(report.submitted_at),
        "sizeMb": 0,
        "pages": [],
        "summary": stored_summary(report),
    }


def admin_data():
    """AdminData (admin.get). `reports` are submitted daily reports with their AI summary.
    `aiReports` reads stored team reports; scanner `devices` has no backend source yet."""
    from accounts.models import TwoFactorReset
    from complaints.services import complaint_dto
    from core.settings_api import admin_dto
    from core.settings_api import company as settings_company
    from core.settings_api import current as current_settings
    from payroll.services import admin_slice

    first_of_month = business_today().replace(day=1)
    staff, directory = employees(), complaints.accounts()
    codes = {e.user_id: e.employee_code for e in staff}
    payroll = admin_slice()
    resets = []
    for reset in TwoFactorReset.objects.select_related("reset_by").order_by("reset_at"):
        if reset.user_id not in codes:
            continue
        renewed = TotpCredential.objects.filter(
            user_id=reset.user_id, confirmed_at__gt=reset.reset_at
        ).exists()
        resets.append(
            {
                "employeeId": codes[reset.user_id],
                "reason": reset.reason,
                "by": reset.reset_by.username,
                "pending": not renewed,
            }
        )
    security_rows = []
    for e in staff:
        row = security(e.user)
        item = {"employeeId": e.employee_code, "backupCodesLeft": row["backupCodesLeft"]}
        if "lastLogin" in row:
            item["lastLogin"] = row["lastLogin"]
        security_rows.append(item)
    return {
        "settings": admin_dto(current_settings(), settings_company()),
        "increments": payroll["increments"],
        "salaryHistory": payroll["salaryHistory"],
        "historicalPoints": [
            point_dto(p) for p in points_qs().filter(entry_date__lt=first_of_month)
        ],
        "reports": [
            legacy_report_dto(r)
            for r in DailyReport.objects.filter(status="submitted")
            .select_related("employee", "ai_summary")
            .order_by("-report_date", "public_id")
        ],
        "aiReports": stored_reports(),
        "complaints": [
            complaint_dto(c, directory)
            for c in Complaint.objects.select_related("author").order_by("-raised_at", "-public_id")
        ],
        "resets": resets,
        "security": security_rows,
        "devices": scanner_devices(),
        "stellar": stellar_status(),
        "finalized": payroll["finalized"],
    }


PROVIDERS = {"disabled": "disabled", "fake": "test_data", "rams": "rams"}


def stellar_status():
    """What the Settings page may truthfully say about the scanner import (no secrets)."""
    from attendance.models import SyncRun
    from core.settings_api import current as current_settings

    row = current_settings()
    run = SyncRun.objects.order_by("-started_at", "-pk").first()
    last = None
    if run is not None:
        last = {
            "status": run.status,
            "at": iso_utc(run.finished_at or run.started_at),
            "inserted": run.inserted_count,
        }
        if run.status == "failed" and run.safe_error_code:
            last["error"] = run.safe_error_code
    return {
        "provider": PROVIDERS.get(django_settings.STELLAR_CLIENT, "disabled"),
        "account": row.stellar_account,
        "credentialSet": bool(row.stellar_credential_encrypted),
        "baseUrl": django_settings.STELLAR_BASE_URL,
        "lastSync": last,
    }


def scanner_devices():
    """Scanner devices seen in imported punches: punch count and latest punch (UTC ISO)."""
    from django.db.models import Count, Max

    from attendance.models import AttendancePunch

    rows = (
        AttendancePunch.objects.exclude(provider_device_id="")
        .values("provider_device_id")
        .annotate(punches=Count("pk"), last=Max("punched_at"))
        .order_by("provider_device_id")
    )
    return [
        {"id": r["provider_device_id"], "punches": r["punches"], "lastPunch": iso_utc(r["last"])}
        for r in rows
    ]


def last_successful_sync():
    """The latest succeeded import and its legacy Dhaka HH:mm display value: a queued run or
    the real fingerprint sync, whichever is newer."""
    from attendance.models import SyncRun
    from attendance.policy import local_time

    run = (
        SyncRun.objects.filter(status="succeeded", finished_at__isnull=False)
        .order_by("-finished_at")
        .first()
    )
    times = [t for t in (run and run.finished_at, last_fingerprint_sync()) if t]
    return run, local_time(max(times)).strftime("%H:%M") if times else ""


def last_fingerprint_sync():
    from attendance.models import StellarSyncState

    state = StellarSyncState.objects.first()
    return state.last_success_at if state else None


def shell_status():
    """ShellStatus: scanner availability, last successful sync and open complaints. A real
    scanner counts as online while its last successful sync is recent."""
    synced = last_fingerprint_sync()
    recent = dt.timedelta(minutes=STALE_SYNC_MINUTES)
    return {
        "scannerOnline": django_settings.STELLAR_CLIENT == "fake"
        or bool(synced and timezone.now() - synced <= recent),
        "lastSync": last_successful_sync()[1],
        "openComplaints": Complaint.objects.filter(resolution__in=["review", "unsolved"]).count(),
    }


def work_data():
    """WorkData (work.get): the KPI work slice (rules, ledger, candidates, overtime, canonical
    events) plus tasks, attendance and the last successful sync time."""
    from kpi.views import work_slice

    today, staff = business_today(), employees()
    first = min((e.joining_date for e in staff), default=today)
    return {
        "tasks": [
            task_dto(t)
            for t in Task.objects.filter(deleted_at__isnull=True)
            .select_related("employee", "created_by")
            .order_by("due_date", "public_id")
        ],
        "attendance": records_for(staff, first, today),
        **work_slice(),
        "productivity": productivity.work_records(today),
        "lastSync": last_successful_sync()[1],
    }
