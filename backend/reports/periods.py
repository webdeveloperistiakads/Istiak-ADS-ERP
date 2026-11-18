"""Weekly/monthly drafts from submitted daily reports: generate, review, submit once."""

import calendar
import datetime as dt
import hashlib
import json

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.models import User
from attendance.leave import approved_leave, iso_utc, scheduled
from attendance.models import AttendanceRecord
from attendance.policy import business_today
from core.access import get_scoped_or_404
from core.audit import record_audit
from core.errors import ContractError
from notifications.services import notify
from people.models import Employee
from reports.dto import items_dto
from reports.models import DailyReport, PeriodReport
from reports.time import TOTAL_FIELDS

SECTIONS = ["totals", "done", "upcoming", "meetings", "time", "highlights", "risks"]


def period_range(kind, day):
    if kind == "monthly":
        first = day.replace(day=1)
        return first, first.replace(day=calendar.monthrange(first.year, first.month)[1])
    first = day - dt.timedelta(days=day.weekday())
    return first, first + dt.timedelta(days=6)


def sources(employee, first, last):
    return list(
        DailyReport.objects.filter(
            employee=employee, status="submitted", report_date__range=(first, last)
        )
        .select_related("time_snapshot")
        .order_by("report_date", "public_id")
    )


def source_version(rows):
    keys = [[r.public_id, r.source_version, r.canonical_sha256] for r in rows]
    return hashlib.sha256(json.dumps(keys).encode()).hexdigest()


def coverage(employee, first, last, rows):
    off = set(
        AttendanceRecord.objects.filter(
            employee=employee, work_date__range=(first, last), status__in=["leave", "weekly_off"]
        ).values_list("work_date", flat=True)
    )
    for leave in approved_leave([employee.pk], first, last):
        day = max(first, leave.from_date)
        while day <= min(last, leave.to_date):
            off.add(day)
            day += dt.timedelta(days=1)
    days = [first + dt.timedelta(days=n) for n in range((last - first).days + 1)]
    expected = [d for d in days if scheduled(employee, d) and d not in off]
    have = {r.report_date for r in rows}
    return {
        "submitted": len(rows),
        "expected": len(expected),
        "missingDates": [d.isoformat() for d in expected if d not in have],
    }


def totals(rows):
    body = {key: 0 for key in TOTAL_FIELDS.values()}
    meetings, breaks = {}, {}
    for row in rows:
        snapshot = row.time_snapshot
        for field, key in TOTAL_FIELDS.items():
            body[key] += getattr(snapshot, field)
        meetings.update((m["id"], m) for m in snapshot.meetings_snapshot)
        breaks.update((b["id"], b) for b in snapshot.breaks_snapshot)
    body.update(meetings=list(meetings.values()), breaks=list(breaks.values()))
    return body


def duration(seconds):
    hours, minutes = divmod(max(0, seconds) // 60, 60)
    return f"{hours}h {minutes:02}m" if hours else f"{minutes}m"


def unique_text(texts):
    seen = {}
    for text in texts:
        seen[" ".join(text.lower().split())] = text
    return list(seen.values())


def summary(rows, cover, time):
    """The deterministic mock-AI summary, matching the frontend's summarySections."""
    lists = [items_dto(r) for r in rows]
    done = unique_text(i["text"] for items in lists for i in items["done"])
    upcoming = unique_text(i["text"] for items in lists for i in items["upcoming"])
    missing = cover["missingDates"]
    return [
        {
            "id": "totals",
            "heading": "Totals",
            "lines": [
                f"{cover['submitted']} submitted daily reports / {cover['expected']} expected days"
            ],
        },
        {"id": "done", "heading": "Done", "lines": done},
        {"id": "upcoming", "heading": "Upcoming", "lines": upcoming},
        {
            "id": "meetings",
            "heading": "Meetings",
            "lines": [f"{m['date']}: {m['title']}" for m in time["meetings"]],
        },
        {
            "id": "time",
            "heading": "Time",
            "lines": [
                f"Working time: {duration(time['workingSeconds'])}",
                f"Break time: {duration(time['breakSeconds'])}",
                f"Approved overtime: {duration(time['approvedOvertimeSeconds'])}",
            ],
        },
        {
            "id": "highlights",
            "heading": "Highlights",
            "lines": [f"{len(done)} distinct completed items recorded."],
        },
        {
            "id": "risks",
            "heading": "Risks and notes",
            "lines": [
                f"Missing daily reports: {', '.join(missing)}"
                if missing
                else "All expected daily reports are present.",
                *[f"{r.report_date}: {r.day_note}" for r in rows if r.day_note],
            ],
        },
    ]


def period_dto(report):
    body = {
        "id": report.public_id,
        "employeeId": report.employee.employee_code,
        "kind": report.kind,
        "from": report.period_from.isoformat(),
        "to": report.period_to.isoformat(),
        "nameSnapshot": report.name_snapshot,
        "usernameSnapshot": report.username_snapshot,
        "roleSnapshot": report.role_snapshot,
        "sourceReportIds": report.source_report_ids,
        "sourceVersion": report.source_version,
        "generatedSummary": report.generated_summary,
        "editedSummary": report.edited_summary,
        "coverage": report.coverage,
        "totals": report.totals,
        "reviewed": report.reviewed,
        "acknowledgedIncomplete": report.acknowledged_incomplete,
        "status": report.status,
    }
    if report.status == "submitted":
        body["submittedAt"] = iso_utc(report.submitted_at)
        if report.pdf_metadata:
            body["pdf"] = report.pdf_metadata
    return body


def build(employee, kind, first, last, at=None, *, allow_empty=False):
    """Fill an unsaved or draft PeriodReport from the current daily sources."""
    rows = sources(employee, first, last)
    if not rows and not allow_empty:
        raise ValidationError({"from": ["No submitted daily reports exist in this period."]})
    cover, time = coverage(employee, first, last, rows), totals(rows)
    generated = summary(rows, cover, time)
    report = at or PeriodReport(
        employee=employee,
        company_id=employee.company_id,
        kind=kind,
        period_from=first,
        period_to=last,
        public_id=f"{kind}:{first.isoformat()}:{employee.employee_code}",
    )
    report.name_snapshot = employee.user.full_name
    report.username_snapshot = employee.user.username
    report.role_snapshot = employee.job_role.name
    report.source_report_ids = [r.public_id for r in rows]
    report.source_version = source_version(rows)
    report.coverage, report.totals = cover, time
    report.generated_summary, report.edited_summary = generated, json.loads(json.dumps(generated))
    report.reviewed = report.acknowledged_incomplete = False
    return report


@transaction.atomic
def auto_draft(employee, kind, first, last):
    """Create only; cron must never replace an employee's edited or submitted report."""
    Employee.objects.select_for_update().get(pk=employee.pk)
    if PeriodReport.objects.filter(employee=employee, kind=kind, period_from=first).exists():
        return False
    report = build(employee, kind, first, last, allow_empty=True)
    report.save()
    notify(
        company_id=employee.company_id,
        event_key=f"period-ready:{report.public_id}:{report.source_version}",
        title="Your report draft is ready",
        body=f"Review your summary for {first} to {last} in Daily Report.",
        audience="employee",
        users=User.objects.filter(pk=employee.user_id),
        related=("period_report", report.public_id),
    )
    return True


@transaction.atomic
def generate(request, employee, values):
    kind = values["kind"]
    first, last = period_range(kind, values["from"])
    if last >= business_today():
        raise ValidationError({"from": ["This period is still open."]})
    Employee.objects.select_for_update().get(pk=employee.pk)
    old = (
        PeriodReport.objects.select_for_update()
        .filter(employee=employee, kind=kind, period_from=first)
        .first()
    )
    if old and (old.status == "submitted" or not values.get("regenerate")):
        return old
    report = build(employee, kind, first, last, at=old)
    report.save()
    notify(
        company_id=employee.company_id,
        event_key=f"period-ready:{report.public_id}:{report.source_version}",
        title="Your report draft is ready",
        body=f"Review your summary for {first} to {last} in Daily Report.",
        audience="employee",
        users=User.objects.filter(pk=employee.user_id),
        related=("period_report", report.public_id),
    )
    record_audit(
        request,
        action="period_report.generated",
        subject_type="period_report",
        subject_public_id=report.public_id,
    )
    return report


def locked_draft(employee, public_id):
    get_scoped_or_404(PeriodReport, public_id=public_id, employee=employee)
    Employee.objects.select_for_update().get(pk=employee.pk)
    return PeriodReport.objects.select_for_update().get(public_id=public_id, employee=employee)


@transaction.atomic
def save_draft(request, employee, public_id, values):
    report = locked_draft(employee, public_id)
    if report.status == "submitted":
        raise ContractError(409, "conflict", message="This report is submitted and locked.")
    report.edited_summary = values["editedSummary"]
    report.reviewed = values["reviewed"]
    report.acknowledged_incomplete = values["acknowledgedIncomplete"]
    report.save()
    record_audit(
        request,
        action="period_report.draft_saved",
        subject_type="period_report",
        subject_public_id=report.public_id,
    )
    return report


def freeze(report, now):
    label = "WeeklyReport" if report.kind == "weekly" else "MonthlyReport"
    report.status, report.submitted_at = "submitted", now
    report.pdf_metadata = {
        "fileName": f"IstiakAds_{label}_{report.username_snapshot}_{report.period_from}.pdf",
        "contentHash": hashlib.sha256(
            json.dumps(report.edited_summary, sort_keys=True).encode()
        ).hexdigest(),
        "generatorVersion": "jspdf-v1",
    }


@transaction.atomic
def submit(request, employee, public_id):
    report = locked_draft(employee, public_id)
    if report.status == "submitted":
        return report  # replay is a read
    if not report.reviewed:
        raise ValidationError({"reviewed": ["Review the summary before submitting."]})
    rows = sources(employee, report.period_from, report.period_to)
    if source_version(rows) != report.source_version:
        raise ContractError(
            409, "conflict", message="New daily reports are available. Regenerate this draft."
        )
    if report.coverage["missingDates"] and not report.acknowledged_incomplete:
        raise ValidationError(
            {"acknowledgedIncomplete": ["Acknowledge incomplete coverage before submitting."]}
        )
    freeze(report, timezone.now())
    report.save()
    notify(
        company_id=employee.company_id,
        event_key=f"period-submitted:{report.public_id}",
        title="Period report submitted",
        body=f"{report.name_snapshot} submitted a report for "
        f"{report.period_from} to {report.period_to}.",
        audience="admin",
        users=User.objects.filter(company_id=employee.company_id, role="admin", is_active=True),
        related=("period_report", report.public_id),
    )
    record_audit(
        request,
        action="period_report.submitted",
        subject_type="period_report",
        subject_public_id=report.public_id,
    )
    return report
