import datetime as dt

import pytest

from attendance.models import AttendanceRecord, BreakEntry
from core.tenancy import tenant_context
from tests.conftest import csrf_client, make_employee, make_user, signed_in
from tests.test_reports import draft, send

pytestmark = pytest.mark.django_db
TODAY = dt.date(2026, 11, 17)


@pytest.fixture
def lunch(reporting, monkeypatch):
    from django.utils import timezone

    from attendance import breaks

    clock = [dt.datetime(2026, 11, 17, 7, tzinfo=dt.UTC)]  # 13:00 Dhaka
    monkeypatch.setattr(timezone, "now", lambda: clock[0])
    monkeypatch.setattr(breaks, "business_today", lambda: TODAY)
    company, admin, employee = reporting
    checked_in(employee)
    return company, admin, employee, clock


def checked_in(employee):
    return AttendanceRecord.all_companies.create(
        company_id=employee.company_id,
        employee=employee,
        work_date=TODAY,
        status="on_time",
        check_in_at=dt.datetime(2026, 11, 17, 4, tzinfo=dt.UTC),
    )


def start(client):
    return send(client, "POST", "/api/v1/me/breaks/start")


def stop(client, break_id):
    return send(client, "POST", f"/api/v1/me/breaks/{break_id}/stop")


CALLS = [
    ("GET", "/api/v1/me/breaks?from=2026-11-17&to=2026-11-17"),
    ("GET", "/api/v1/me/breaks/active"),
    ("POST", "/api/v1/me/breaks/start"),
    ("POST", "/api/v1/me/breaks/missing/stop"),
    ("GET", "/api/v1/admin/breaks/active"),
    ("GET", "/api/v1/admin/breaks?from=2026-11-17&to=2026-11-17"),
    ("POST", "/api/v1/admin/breaks/missing/end"),
]


@pytest.mark.parametrize("method,path", CALLS)
def test_signed_out_is_401(method, path):
    assert send(csrf_client(), method, path).status_code == 401


@pytest.mark.parametrize("method,path", CALLS)
def test_wrong_role_is_403(lunch, method, path):
    _, admin, employee, _ = lunch
    user = employee.user if "/admin/" in path else admin
    assert send(signed_in(user), method, path).status_code == 403


def test_foreign_or_missing_break_is_404(lunch, company_b):
    company, admin, employee, _ = lunch
    peer = make_employee(company, "IA-0002", "breaks.peer")
    checked_in(peer)
    theirs = start(signed_in(peer.user)).json()
    own = signed_in(employee.user)
    assert stop(own, theirs["id"]).status_code == 404
    assert stop(own, "missing").status_code == 404
    outsider = signed_in(make_user(company_b, "foreign.admin", role="admin"))
    body = {"reason": "Checked"}
    path = f"/api/v1/admin/breaks/{theirs['id']}/end"
    assert send(outsider, "POST", path, body).status_code == 404
    assert send(signed_in(admin), "POST", path, body).status_code == 200


def test_one_active_break_and_stop_returns_time_taken(lunch):
    company, _, employee, clock = lunch
    own = signed_in(employee.user)
    assert own.get("/api/v1/me/breaks/active").json() is None
    started = start(own)
    assert started.status_code == 200
    body = started.json()
    assert body["employeeId"] == "IA-0001" and "endedAt" not in body
    assert start(own).status_code == 409
    with tenant_context(company):
        assert BreakEntry.objects.filter(ended_at__isnull=True).count() == 1
    clock[0] += dt.timedelta(minutes=35, seconds=20)
    assert own.get("/api/v1/me/breaks/active").json()["durationSeconds"] == 2120
    stopped = stop(own, body["id"])
    assert stopped.status_code == 200
    done = stopped.json()
    assert done["durationSeconds"] == 2120 and done["version"] == 2
    assert done["endedAt"] == "2026-11-17T07:35:20.000Z"
    clock[0] += dt.timedelta(minutes=5)
    assert stop(own, body["id"]).json() == done  # repeat returns the original end
    assert start(own).status_code == 200  # a new break once the old one stopped


def test_start_needs_open_check_in(lunch):
    company, _, employee, _ = lunch
    own = signed_in(employee.user)
    AttendanceRecord.all_companies.filter(employee=employee).update(
        check_out_at=dt.datetime(2026, 11, 17, 6, tzinfo=dt.UTC)
    )
    assert start(own).status_code == 422
    assert send(own, "POST", "/api/v1/me/breaks/start", {"startedAt": "x"}).status_code == 422


def test_employee_writes_locked_during_break(lunch):
    _, admin, employee, _ = lunch
    own = signed_in(employee.user)
    body = start(own).json()
    task = {"title": "Banner", "client": "", "dueDate": "2026-11-18"}
    assert draft(own, date="2026-11-17").status_code == 409
    assert send(own, "POST", "/api/v1/me/tasks", task).status_code == 409
    meeting = {"date": "2026-11-17", "title": "Sync", "startTime": "10:00", "endTime": "10:30"}
    assert send(own, "POST", "/api/v1/me/meetings", meeting).status_code == 409
    assert own.get("/api/v1/me/reports").status_code == 200  # reads stay open
    assert signed_in(admin).get("/api/v1/admin/breaks/active").json()[0]["id"] == body["id"]
    stop(own, body["id"])
    assert draft(own, date="2026-11-17").status_code == 200


def test_break_totals_reach_employee_and_admin_data(lunch):
    _, admin, employee, clock = lunch
    own = signed_in(employee.user)
    body = start(own).json()
    clock[0] += dt.timedelta(minutes=30)
    stop(own, body["id"])
    clock[0] += dt.timedelta(hours=1)
    time = own.get("/api/v1/me/reports/daily/2026-11-17/draft").json()["time"]
    assert time["breakSeconds"] == 1800
    assert time["workingSeconds"] == time["grossSeconds"] - 1800
    assert [b["id"] for b in time["breaks"]] == [body["id"]]
    mine = own.get("/api/v1/me/breaks?from=2026-11-17&to=2026-11-17").json()
    listed = signed_in(admin).get("/api/v1/admin/breaks?from=2026-11-17&to=2026-11-17").json()
    assert mine == listed and listed[0]["durationSeconds"] == 1800
    assert signed_in(admin).get("/api/v1/admin/breaks/active").json() == []
