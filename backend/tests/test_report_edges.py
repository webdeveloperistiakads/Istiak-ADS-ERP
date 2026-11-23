import datetime as dt

import pytest

from attendance.models import BreakEntry
from core.tenancy import tenant_context
from reports.time import time_snapshot
from tasks.models import Task
from tests.conftest import make_employee, signed_in
from tests.test_reports import DAY, attendance, draft, meeting, send, submit

pytestmark = pytest.mark.django_db


def test_schedule_snapshot_preserves_fractional_hours(reporting):
    _, _, employee = reporting
    employee.working_hours = 8.12345
    employee.save()
    own = signed_in(employee.user)
    response = submit(own, draft(own).json())
    assert response.status_code == 200
    assert response.json()["productivitySnapshot"]["scheduledSeconds"] == pytest.approx(
        8.12345 * 3600
    )


def test_task_autofill_counts_and_foreign_reference_404(reporting, company_b):
    company, _, employee = reporting
    foreign = make_employee(company_b, "IA-0002", "report.task.foreign")
    for emp, key, status in [
        (employee, "done", "done"),
        (employee, "open", "pending"),
        (foreign, "foreign", "pending"),
    ]:
        Task.all_companies.create(
            company_id=emp.company_id,
            public_id=key,
            employee=emp,
            created_by=emp.user,
            title="Delivery",
            client="Client",
            status=status,
            due_date=dt.date(2026, 11, 16),
            original_due=dt.date(2026, 11, 16),
            completed_date=dt.date(2026, 11, 16) if status == "done" else None,
        )
    own = signed_in(employee.user)
    body = own.get(f"/api/v1/me/reports/daily/{DAY}/draft").json()
    assert body["done"][0]["taskId"] == "done"
    assert body["upcoming"][0]["taskId"] == "open"
    assert draft(own, done=[{"id": "x", "text": "X", "taskId": "foreign"}]).status_code == 404
    saved = draft(
        own,
        done=[
            {"id": "task", "text": "Delivery — Client", "taskId": "done"},
            {"id": "repeat", "text": "delivery — client"},
            {"id": "free", "text": "Another item"},
        ],
        upcoming=[{"id": "u", "text": "Free"}, {"id": "u2", "text": " free "}],
    ).json()
    frozen = submit(own, saved).json()
    assert frozen["productivitySnapshot"]["doneCount"] == 2
    assert frozen["productivitySnapshot"]["upcomingCount"] == 1


def test_cross_midnight_break_clipped_to_attendance(reporting):
    company, _, employee = reporting
    attendance(employee)
    with tenant_context(company):
        BreakEntry.objects.create(
            public_id="overnight",
            employee=employee,
            started_at=dt.datetime(2026, 11, 15, 17, tzinfo=dt.UTC),
            ended_at=dt.datetime(2026, 11, 16, 5, tzinfo=dt.UTC),
        )
        result = time_snapshot(employee, dt.date(2026, 11, 16))
        assert result["breakSeconds"] == 3600
        assert len(result["breaks"]) == 1


def test_off_day_meeting_and_bad_query_ranges(reporting):
    _, admin, employee = reporting
    own = signed_in(employee.user)
    attendance(employee, "2026-11-13")  # Friday; real punches don't make it scheduled
    assert meeting(own, date="2026-11-13").status_code == 422
    assert own.get("/api/v1/me/meetings?from=2026-11-17&to=2026-11-16").status_code == 422
    assert own.get("/api/v1/me/reports?from=2026-11-17&to=2026-11-16").status_code == 422
    assert signed_in(admin).get("/api/v1/admin/reports?kind=bad").status_code == 422


def test_submitted_snapshot_read_retries_after_finalization(reporting):
    from payroll.models import PayrollMonth

    company, _, employee = reporting
    own = signed_in(employee.user)
    value = draft(own).json()
    frozen = submit(own, value).json()
    with tenant_context(company):
        PayrollMonth.objects.filter(month="2026-11").update(status="finalized")
    assert submit(own, value).json() == frozen
    assert own.get(f"/api/v1/me/reports/daily/{DAY}/draft").json() == frozen


def test_future_break_lock_and_stopped_break_past_report_note_only_submit(reporting):
    company, _, employee = reporting
    with tenant_context(company):
        break_row = BreakEntry.objects.create(
            public_id="today",
            employee=employee,
            started_at=dt.datetime(2026, 11, 17, 7, tzinfo=dt.UTC),
        )
    own = signed_in(employee.user)
    assert draft(own, done=[], upcoming=[], dayNote="Client follow-up.").status_code == 409
    with tenant_context(company):
        BreakEntry.objects.filter(pk=break_row.pk).update(
            ended_at=dt.datetime(2026, 11, 17, 8, tzinfo=dt.UTC)
        )
    response = submit(own, draft(own, done=[], upcoming=[], dayNote="Client follow-up.").json())
    assert response.status_code == 200
    assert response.json()["time"]["workingSeconds"] == 0  # no invented attendance
    assert (
        send(
            own,
            "POST",
            f"/api/v1/me/reports/daily/{response.json()['id']}/submit",
            {"nameSnapshot": "Fake"},
        ).status_code
        == 422
    )
