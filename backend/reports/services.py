"""Daily draft replacement, immutable submission and first-evidence KPI proposals."""

import datetime as dt
import hashlib
import json

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.models import User
from ai.services import summarize_after_submit
from attendance.leave import approved_leave, scheduled
from attendance.models import AttendanceRecord, BreakEntry
from attendance.policy import business_today, business_tz
from core.access import get_scoped_or_404
from core.audit import record_audit
from core.errors import ContractError
from kpi.services import evaluate_event
from notifications.services import notify
from payroll.services import lock_months
from people.models import Employee
from reports.dto import items_dto, report_dto
from reports.models import DailyReport, ReportItem, ReportTimeSnapshot
from reports.time import TOTAL_FIELDS, instant, time_snapshot
from tasks.models import Task


def report_id(employee, day):
    return f"{day.isoformat()}-{employee.employee_code}"


def check_date(employee, day):
    if day > business_today() or day < employee.joining_date:
        raise ValidationError({"date": ["Choose a date from joining through today."]})


def names(employee):
    return {
        "nameSnapshot": employee.user.full_name,
        "usernameSnapshot": employee.user.username,
        "roleSnapshot": employee.job_role.name,
    }


def task_text(task):
    return f"{task.title} — {task.client}" if task.client else task.title


def autofill(employee, day):
    tasks = Task.objects.filter(employee=employee, deleted_at__isnull=True)
    done = [
        {"id": f"task:{t.public_id}", "text": task_text(t), "taskId": t.public_id}
        for t in tasks.filter(status="done", completed_date=day).order_by(
            "created_at", "public_id"
        )[:50]
    ]
    upcoming = [
        {
            "id": f"task:{t.public_id}",
            "text": task_text(t),
            "taskId": t.public_id,
            "dueDate": t.due_date.isoformat(),
        }
        for t in tasks.exclude(status="done").order_by("due_date", "public_id")[:50]
    ]
    return {"done": done, "upcoming": upcoming}


def daily_draft(employee, day):
    check_date(employee, day)
    report = DailyReport.objects.filter(employee=employee, report_date=day).first()
    if report:
        return report_dto(report)
    return {
        "id": report_id(employee, day),
        "kind": "daily",
        "employeeId": employee.employee_code,
        "date": day.isoformat(),
        **names(employee),
        **autofill(employee, day),
        "dayNote": "",
        "time": time_snapshot(employee, day),
        "status": "draft",
        "sourceVersion": "auto",
    }


def clean_items(employee, items):
    result, seen = [], set()
    for item in items:
        task = None
        if item.get("taskId"):
            task = get_scoped_or_404(
                Task, public_id=item["taskId"], employee=employee, deleted_at__isnull=True
            )
        text = item["text"].strip()
        if not text:
            continue
        key = item["id"] or f"item:{len(result) + 1}"
        while key in seen:
            key += "'"
        seen.add(key)
        result.append(
            {"client_item_id": key, "text": text, "task": task, "due_date": item.get("dueDate")}
        )
    return result


@transaction.atomic
def save_draft(request, employee, values):
    day = values["date"]
    check_date(employee, day)
    lock_months(day, day)
    employee = Employee.objects.select_for_update().get(pk=employee.pk)
    report = (
        DailyReport.objects.select_for_update().filter(employee=employee, report_date=day).first()
    )
    if report and report.status == "submitted":
        raise ContractError(409, "conflict", message="This report has already been submitted.")
    lists = {kind: clean_items(employee, values[kind]) for kind in ("done", "upcoming")}
    if report is None:
        report = DailyReport(
            employee=employee,
            company_id=employee.company_id,
            report_date=day,
            public_id=report_id(employee, day),
        )
    report.name_snapshot, report.username_snapshot, report.role_snapshot = (
        employee.user.full_name,
        employee.user.username,
        employee.job_role.name,
    )
    report.day_note = values["dayNote"]
    report.source_version = timezone.now().isoformat()
    report.save()
    report.items.all().delete()
    for kind, rows in lists.items():
        for ordinal, item in enumerate(rows, 1):
            ReportItem.objects.create(daily_report=report, list_kind=kind, ordinal=ordinal, **item)
    record_audit(
        request,
        action="report.draft_saved",
        subject_type="daily_report",
        subject_public_id=report.public_id,
    )
    return report


def item_counts(report):
    completed = list(
        Task.objects.filter(
            employee=report.employee,
            deleted_at__isnull=True,
            status="done",
            completed_date=report.report_date,
        )
    )
    ids = {task.public_id for task in completed}
    normalize = lambda text: " ".join(text.lower().split())  # noqa: E731
    texts = {normalize(text) for task in completed for text in (task.title, task_text(task))}
    lists = items_dto(report)
    free = {
        normalize(item["text"])
        for item in lists["done"]
        if item.get("taskId") not in ids and normalize(item["text"]) not in texts
    }
    references = [item for item in lists["upcoming"] if item.get("taskId")]
    reference_texts = {normalize(item["text"]) for item in references}
    upcoming = len({item["taskId"] for item in references}) + len(
        {
            normalize(item["text"])
            for item in lists["upcoming"]
            if not item.get("taskId") and normalize(item["text"]) not in reference_texts
        }
    )
    return len(ids) + len(free), upcoming


def capture(report, now, *, snapshot=None):
    """Capture server-owned identity, time, schedule, counts and PDF metadata once."""
    employee = report.employee
    report.name_snapshot, report.username_snapshot, report.role_snapshot = (
        employee.user.full_name,
        employee.user.username,
        employee.job_role.name,
    )
    snapshot = (
        snapshot if snapshot is not None else time_snapshot(employee, report.report_date, now)
    )
    report.status, report.submitted_at, report.source_version = "submitted", now, now.isoformat()
    report.scheduled_seconds = employee.working_hours * 3600
    report.done_count, report.upcoming_count = item_counts(report)
    ReportTimeSnapshot.objects.create(
        daily_report=report,
        **{field: snapshot[key] for field, key in TOTAL_FIELDS.items()},
        meetings_snapshot=snapshot["meetings"],
        breaks_snapshot=snapshot["breaks"],
        attendance_source_version=hashlib.sha256(
            json.dumps(snapshot, sort_keys=True).encode()
        ).hexdigest(),
        captured_at=now,
    )
    report.canonical_sha256 = hashlib.sha256(
        json.dumps(
            {
                "identity": names(employee),
                "date": report.report_date.isoformat(),
                "items": items_dto(report),
                "note": report.day_note,
                "time": snapshot,
                "counts": [report.scheduled_seconds, report.done_count, report.upcoming_count],
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    report.pdf_metadata = {
        "fileName": f"IstiakAds_DailyReport_{report.username_snapshot}_{report.report_date}.pdf",
        "contentHash": report.canonical_sha256,
        "generatorVersion": "jspdf-v1",
    }
    report.save()


@transaction.atomic
def submit(request, employee, public_id):
    source = get_scoped_or_404(DailyReport, public_id=public_id, employee=employee)
    months = lock_months(source.report_date, source.report_date, allow_finalized=True)
    Employee.objects.select_for_update().get(pk=employee.pk)
    report = DailyReport.objects.select_for_update().get(pk=source.pk)
    if report.status == "submitted":
        return report  # replay is a read, including after month finalization
    if months[0].status == "finalized":
        raise ContractError(409, "conflict", message="This payroll month is finalized.")
    check_date(employee, report.report_date)
    if not report.items.exists() and not report.day_note.strip():
        raise ValidationError({"body": ["Add a report item or day note before submitting."]})
    end = instant(report.report_date + dt.timedelta(days=1), dt.time())
    if BreakEntry.objects.filter(
        employee=employee, ended_at__isnull=True, started_at__lt=end
    ).exists():
        raise ContractError(409, "conflict", message="Stop the running break before submitting.")
    now = timezone.now()
    capture(report, now)
    if now.astimezone(business_tz()).date() == report.report_date:
        evaluate_event(
            employee=employee,
            key=f"report-submitted:{report.public_id}",
            date=report.report_date,
            event="report_submitted",
            condition="report_on_time",
            value=1,
        )
    notify(
        company_id=employee.company_id,
        event_key=f"report-submitted:{report.public_id}",
        title=f"Daily report submitted by {employee.user.full_name}",
        body=str(report.report_date),
        audience="admin",
        users=User.objects.filter(company_id=employee.company_id, role="admin", is_active=True),
        related=("daily_report", report.public_id),
    )
    record_audit(
        request,
        action="report.submitted",
        subject_type="daily_report",
        subject_public_id=report.public_id,
    )
    # After commit: the report is saved first; a down or slow AI only leaves no summary.
    transaction.on_commit(lambda: summarize_after_submit(report.pk))
    return report


def queue_missing_reports(today=None):
    today = today or business_today()
    made = []
    rows = (
        AttendanceRecord.objects.filter(work_date__lt=today)
        .exclude(status__in=["leave", "weekly_off"])
        .select_related("employee")
        .order_by("work_date", "employee_id")
    )
    for record in rows:
        employee, day = record.employee, record.work_date
        if not scheduled(employee, day) or approved_leave([employee.pk], day, day).exists():
            continue
        with transaction.atomic():
            month = lock_months(day, day, allow_finalized=True)[0]
            if (
                month.status == "finalized"
                or DailyReport.objects.filter(
                    employee=employee, report_date=day, status="submitted"
                ).exists()
            ):
                continue
            made.extend(
                evaluate_event(
                    employee=employee,
                    key=f"report-missing:{employee.employee_code}:{day}",
                    date=day,
                    event="report_missing",
                    condition="report_missing",
                    value=1,
                    reason="Daily report missing",
                )
            )
    return made
