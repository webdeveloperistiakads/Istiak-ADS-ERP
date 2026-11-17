import datetime as dt
import json

import pytest
from django.utils import timezone

from attendance.models import AttendanceRecord, BreakEntry
from core.tenancy import tenant_context
from kpi.models import KpiCandidate, KpiRule, PointEntry
from payroll.models import PayrollMonth
from reports.models import DailyReport, ReportItem, ReportTimeSnapshot
from tests.conftest import csrf_client, csrf_headers, make_employee, make_user, signed_in

pytestmark = pytest.mark.django_db
DAY = "2026-11-16"


@pytest.fixture
def reporting(company_a, monkeypatch):
    from reports import services

    now = dt.datetime(2026, 11, 17, 15, tzinfo=dt.UTC)
    monkeypatch.setattr(timezone, "now", lambda: now)
    monkeypatch.setattr(services, "business_today", lambda: now.date())
    admin = make_user(company_a, "reports.admin", role="admin")
    employee = make_employee(company_a, "IA-0001", "reports.employee")
    return company_a, admin, employee


def send(client, method, path, data=None, **headers):
    client.get("/api/v1/auth/csrf")
    return client.generic(
        method,
        path,
        json.dumps(data if data is not None else {}),
        content_type="application/json",
        **csrf_headers(client),
        **headers,
    )


def draft(client, date=DAY, **changes):
    body = {
        "date": date,
        "done": [{"id": "d1", "text": "Client delivery"}],
        "upcoming": [{"id": "u1", "text": "Follow up"}],
        "dayNote": "",
    }
    body.update(changes)
    return send(client, "PUT", "/api/v1/me/reports/daily", body)


def submit(client, value):
    return send(client, "POST", f"/api/v1/me/reports/daily/{value['id']}/submit")


def attendance(employee, day=DAY):
    day = dt.date.fromisoformat(day)
    return AttendanceRecord.all_companies.create(
        company_id=employee.company_id,
        employee=employee,
        work_date=day,
        status="on_time",
        check_in_at=dt.datetime.combine(day, dt.time(4), tzinfo=dt.UTC),
        check_out_at=dt.datetime.combine(day, dt.time(13), tzinfo=dt.UTC),
    )


def meeting(client, date=DAY, **changes):
    body = {"date": date, "title": "Client review", "startTime": "11:00", "endTime": "12:00"}
    body.update(changes)
    return send(client, "POST", "/api/v1/me/meetings", body)


CALLS = [
    ("GET", f"/api/v1/me/reports/daily/{DAY}/draft"),
    ("PUT", "/api/v1/me/reports/daily"),
    ("POST", "/api/v1/me/reports/daily/missing/submit"),
    ("GET", "/api/v1/me/reports"),
    ("GET", "/api/v1/admin/reports"),
    ("GET", "/api/v1/reports/missing"),
    ("GET", "/api/v1/me/meetings"),
    ("POST", "/api/v1/me/meetings"),
    ("PATCH", "/api/v1/me/meetings/missing"),
    ("GET", "/api/v1/admin/meetings"),
]


@pytest.mark.parametrize("method,path", CALLS)
def test_signed_out_authenticates_before_lookup_or_validation(method, path):
    assert send(csrf_client(), method, path).status_code == 401


@pytest.mark.parametrize("method,path", [item for item in CALLS if "/me/" in item[1]])
def test_admin_cannot_use_employee_actions(reporting, method, path):
    _, admin, _ = reporting
    assert send(signed_in(admin), method, path).status_code == 403


def test_drafts_are_date_unique_and_submissions_immutable(reporting):
    company, admin, employee = reporting
    own = signed_in(employee.user)
    initial = own.get(f"/api/v1/me/reports/daily/{DAY}/draft")
    assert initial.status_code == 200 and initial.json()["status"] == "draft"
    assert not DailyReport.all_companies.exists()  # GET doesn't persist an empty draft
    first = draft(own)
    again = draft(own, dayNote="Updated")
    assert first.status_code == again.status_code == 200
    assert first.json()["id"] == again.json()["id"]
    with tenant_context(company):
        assert DailyReport.objects.count() == 1
        assert ReportItem.objects.count() == 2
    hidden = signed_in(admin).get(f"/api/v1/reports/{first.json()['id']}")
    assert hidden.status_code == 404
    assert signed_in(admin).get("/api/v1/admin/reports").json()["total"] == 0
    response = submit(own, first.json())
    assert response.status_code == 200
    body = response.json()
    assert body["nameSnapshot"] == employee.user.full_name
    assert body["roleSnapshot"] == employee.job_role.name
    assert body["pdf"]["fileName"].endswith(f"_{DAY}.pdf")
    assert len(body["pdf"]["contentHash"]) == 64
    assert submit(own, body).json() == body
    assert draft(own).status_code == 409
    assert own.get(f"/api/v1/me/reports/daily/{DAY}/draft").json() == body
    assert signed_in(admin).get(f"/api/v1/reports/{body['id']}").json() == body
    assert signed_in(admin).get("/api/v1/admin/reports").json()["total"] == 1
    with tenant_context(company):
        assert ReportTimeSnapshot.objects.count() == 1
    employee.user.full_name = "Renamed"
    employee.user.save()
    assert own.get(f"/api/v1/reports/{body['id']}").json() == body


def test_company_and_owner_isolation(reporting, company_b):
    _, admin, employee = reporting
    peer = make_employee(employee.company, "IA-0002", "reports.peer")
    foreign = make_employee(company_b, "IA-0001", "reports.foreign")
    foreign_admin = make_user(company_b, "foreign.admin", role="admin")
    own = signed_in(employee.user)
    saved = draft(own).json()
    for user in (peer.user, foreign.user, foreign_admin):
        client = signed_in(user)
        assert client.get(f"/api/v1/reports/{saved['id']}").status_code == 404
        if user.role == "employee":
            assert submit(client, saved).status_code == 404
    assert signed_in(employee.user).get("/api/v1/admin/reports").status_code == 403
    assert signed_in(employee.user).get("/api/v1/admin/meetings").status_code == 403
    assert own.get("/api/v1/me/reports?employeeId=IA-0002").json()["total"] == 1
    assert draft(signed_in(foreign.user)).status_code == 200  # same public id, isolated company
    assert signed_in(foreign_admin).get("/api/v1/admin/reports").json()["total"] == 0


def test_meetings_are_in_daily_snapshot_and_locked_after_submission(reporting):
    _, admin, employee = reporting
    attendance(employee)
    own = signed_in(employee.user)
    saved = meeting(own)
    assert saved.status_code == 200
    body = saved.json()
    assert body["startAt"].startswith(f"{DAY}T05:00")
    value = draft(own).json()
    assert value["time"]["meetings"] == [body]
    assert value["time"]["meetingSeconds"] == 3600
    frozen = submit(own, value).json()
    assert meeting(own).status_code == 409
    change = {"date": "2026-11-15", "title": "Moved", "startTime": "11:00", "endTime": "12:00"}
    assert send(own, "PATCH", f"/api/v1/me/meetings/{body['id']}", change).status_code == 409
    assert own.get(f"/api/v1/reports/{value['id']}").json() == frozen
    assert signed_in(admin).get(
        f"/api/v1/admin/meetings?employeeId=IA-0001&from={DAY}&to={DAY}"
    ).json() == [body]
    assert send(signed_in(admin), "POST", "/api/v1/admin/meetings").status_code == 403


def test_finalized_month_blocks_drafts_submission_and_meeting_edits(reporting):
    company, admin, employee = reporting
    own = signed_in(employee.user)
    attendance(employee)
    saved = draft(own).json()
    logged = meeting(own).json()
    with tenant_context(company):
        PayrollMonth.objects.filter(month="2026-11").update(status="finalized")
    assert draft(own).status_code == 409
    assert submit(own, saved).status_code == 409
    assert meeting(own).status_code == 409
    change = {"date": DAY, "title": "Changed", "startTime": "11:00", "endTime": "12:00"}
    assert send(own, "PATCH", f"/api/v1/me/meetings/{logged['id']}", change).status_code == 409


@pytest.mark.parametrize(
    "changes",
    [
        {"date": "2026-11-18"},
        {"date": "2024-01-01"},
        {"date": "2026-02-30"},
        {"nameSnapshot": "Forged"},
        {"employeeId": "IA-0002"},
        {"done": [{"id": "d", "text": "x" * 501}]},
    ],
)
def test_report_input_validation(reporting, changes):
    _, _, employee = reporting
    assert draft(signed_in(employee.user), **changes).status_code == 422


def test_empty_cleaning_deduplication_and_active_break_gate(reporting):
    company, _, employee = reporting
    own = signed_in(employee.user)
    saved = draft(own, done=[{"id": "x", "text": "   "}], upcoming=[]).json()
    assert saved["done"] == []
    assert submit(own, saved).status_code == 422
    saved = draft(own, done=[{"id": "x", "text": " A "}, {"id": "x", "text": "B"}]).json()
    assert [item["id"] for item in saved["done"]] == ["x", "x'"]
    with tenant_context(company):
        BreakEntry.objects.create(
            public_id="running",
            employee=employee,
            started_at=dt.datetime(2026, 11, 15, 7, tzinfo=dt.UTC),
        )
    assert submit(own, saved).status_code == 409


def test_on_time_submission_proposes_once_and_late_submission_does_not(reporting):
    company, _, employee = reporting
    own = signed_in(employee.user)
    with tenant_context(company):
        KpiRule.objects.create(
            public_id="R6",
            name="Report on time",
            event="report_submitted",
            condition="report_on_time",
            threshold=1,
            direction="reward",
            points=1,
            max_per_day=1,
            enabled=True,
        )
    value = draft(own, date="2026-11-17").json()
    assert submit(own, value).status_code == 200
    assert submit(own, value).status_code == 200
    assert submit(own, draft(own).json()).status_code == 200  # earlier day, submitted late
    with tenant_context(company):
        assert KpiCandidate.objects.count() == 1
        assert KpiCandidate.objects.get().status == "pending"
        assert PointEntry.objects.count() == 0
