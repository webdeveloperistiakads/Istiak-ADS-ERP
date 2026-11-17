"""B4a: attendance calendars, late policy, overtime requests and decisions."""

import datetime as dt
import io

import pytest
from django.core.management import call_command
from django.utils import timezone

from accounts.models import User
from attendance.models import AttendanceRecord, OvertimeEntry
from attendance.policy import (
    LatePolicy,
    business_tz,
    is_late,
    late_summary,
    monthly_late_summary,
    overtime_points,
)
from core.models import AuditEvent, Company, CompanySettings
from people.models import Employee
from tests.conftest import csrf_client, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db
TODAY = dt.date(2026, 11, 17)


@pytest.fixture(autouse=True)
def demo(settings, monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: dt.datetime(2026, 11, 17, 7, tzinfo=dt.UTC))
    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    settings.DEBUG = False


@pytest.fixture
def sadia():
    return signed_in(User.objects.get(username="sadia.karim"))


@pytest.fixture
def rahim():
    return signed_in(User.objects.get(username="rahim.uddin"))


@pytest.fixture
def other_company():
    company = Company.objects.create(name="Other Co", slug="other-co")
    admin = make_user(company, "other.admin", role="admin")
    employee = make_employee(company, "IA-5001", "outsider.one")
    record = AttendanceRecord.all_companies.create(
        company=company,
        employee=employee,
        work_date=dt.date(2026, 11, 2),
        status="on_time",
        check_in_at=at(dt.date(2026, 11, 2), "10:00"),
        check_out_at=at(dt.date(2026, 11, 2), "21:00"),
    )
    entry = OvertimeEntry.all_companies.create(
        company=company,
        public_id="ot-foreign",
        employee=employee,
        attendance_record=record,
        work_date=record.work_date,
        office_end=dt.time(19),
        check_out=dt.time(21),
        reason="x",
    )
    return company, admin, entry


def at(day, hhmm):
    return dt.datetime.combine(day, dt.time.fromisoformat(hhmm), tzinfo=business_tz())


def employee(code):
    return Employee.all_companies.get(employee_code=code)


# --- late policy ---


@pytest.mark.parametrize(
    ("lates", "cut", "left"),
    [(0, 0, 0), (1, 0, 1), (2, 0, 2), (3, 1, 0), (5, 1, 2), (6, 2, 0), (7, 2, 1)],
)
def test_every_three_lates_cut_one_day(lates, cut, left):
    summary = late_summary(lates, LatePolicy(lates_per_deduction=3))
    assert (summary.deduction_days, summary.toward_next_cut) == (cut, left)


def test_late_is_strictly_after_grace():
    assert not is_late(dt.time(10, 10), dt.time(10), 10)
    assert is_late(dt.time(10, 11), dt.time(10), 10)
    assert not is_late(dt.time(9, 50), dt.time(10), 10)


def _late_day(emp, day):
    AttendanceRecord.all_companies.update_or_create(
        company_id=emp.company_id,
        employee=emp,
        work_date=day,
        defaults={
            "status": "on_time",
            "check_in_at": at(day, "10:30"),
            "check_out_at": at(day, "19:00"),
        },
    )


def test_leftover_lates_reset_each_month():
    emp = employee("IA-1001")
    for day in (dt.date(2026, 10, 5), dt.date(2026, 10, 6)):
        _late_day(emp, day)
    oct_ = monthly_late_summary(emp, "2026-10")
    assert (oct_.late_days, oct_.deduction_days, oct_.toward_next_cut) == (2, 0, 2)
    nov = monthly_late_summary(emp, "2026-11")  # seeded: no lates for IA-1001
    assert (nov.late_days, nov.deduction_days) == (0, 0)
    _late_day(emp, dt.date(2026, 11, 2))
    assert monthly_late_summary(emp, "2026-11").late_days == 1  # October's 2 do not carry over


def test_seeded_late_counts_match_mock():
    assert monthly_late_summary(employee("IA-1024"), "2026-11").late_days == 3
    rahim = monthly_late_summary(employee("IA-1024"), "2026-11")
    assert (rahim.deduction_days, rahim.toward_next_cut) == (1, 0)
    imran = monthly_late_summary(employee("IA-1019"), "2026-11")
    assert (imran.late_days, imran.deduction_days, imran.toward_next_cut) == (4, 1, 1)


def test_late_threshold_and_grace_come_from_company_settings():
    CompanySettings.all_companies.update(lates_per_deduction=2, grace_minutes=20)
    rahim = monthly_late_summary(employee("IA-1024"), "2026-11")
    # Rahim checked in 12, 14 and 18 minutes after start: all within a 20-minute grace.
    assert rahim.late_days == 0
    CompanySettings.all_companies.update(grace_minutes=10)
    rahim = monthly_late_summary(employee("IA-1024"), "2026-11")
    assert (rahim.late_days, rahim.deduction_days, rahim.toward_next_cut) == (3, 1, 1)


def test_leave_and_weekly_off_never_count_as_late():
    emp = employee("IA-1024")
    AttendanceRecord.all_companies.filter(employee=emp, work_date=dt.date(2026, 11, 8)).update(
        check_in_at=at(dt.date(2026, 11, 8), "11:00")
    )
    assert monthly_late_summary(emp, "2026-11").late_days == 3


@pytest.mark.parametrize(
    ("minutes", "already", "points"),
    [(59, 0, 0), (60, 0, 1), (150, 0, 2), (300, 0, 3), (90, 150, 1), (120, 180, 0)],
)
def test_overtime_points_full_hours_capped_at_three(minutes, already, points):
    assert overtime_points(minutes, already) == points


# --- access ---

URLS = [
    "/api/v1/me/attendance?month=2026-11",
    "/api/v1/admin/attendance?month=2026-11",
    "/api/v1/employees/IA-1024/attendance?month=2026-11",
    "/api/v1/me/overtime",
    "/api/v1/admin/overtime",
]


@pytest.mark.parametrize("url", URLS)
def test_signed_out_401(url):
    assert_error(csrf_client().get(url), 401, "unauthenticated")


def test_wrong_role_403(sadia, rahim):
    assert_error(sadia.get("/api/v1/me/attendance?month=2026-11"), 403, "forbidden")
    assert_error(sadia.get("/api/v1/me/overtime"), 403, "forbidden")
    assert_error(rahim.get("/api/v1/admin/attendance?month=2026-11"), 403, "forbidden")
    assert_error(rahim.get("/api/v1/admin/overtime"), 403, "forbidden")
    decision = post(
        rahim, "/api/v1/admin/overtime/decision", {"ids": ["OT-1"], "status": "approved"}
    )
    assert_error(decision, 403, "forbidden")


def test_employee_attendance_is_own_or_admin(sadia, rahim, other_company):
    assert len(rahim.get("/api/v1/employees/IA-1024/attendance?month=2026-11").json()) == 11
    assert_error(rahim.get("/api/v1/employees/IA-1001/attendance?month=2026-11"), 404, "not_found")
    assert len(sadia.get("/api/v1/employees/IA-1001/attendance?month=2026-11").json()) == 11
    assert_error(sadia.get("/api/v1/employees/IA-5001/attendance?month=2026-11"), 404, "not_found")
    assert_error(sadia.get("/api/v1/employees/IA-1001/attendance?month=2026-13"), 422, "validation")


# --- calendars ---


def test_my_calendar_matches_mock(rahim):
    body = rahim.get("/api/v1/me/attendance?month=2026-11").json()
    assert body["month"] == "2026-11" and [x["id"] for x in body["leave"]] == ["L-0003"]
    assert body["availableFrom"] == "2025-01-12"
    days = {r["date"]: r for r in body["records"]}
    assert len(days) == 11
    assert days[TODAY.isoformat()] == {
        "employeeId": "IA-1024",
        "date": TODAY.isoformat(),
        "status": "on_time",
        "checkIn": "10:00",
    }
    assert days["2026-11-09"] == {
        "employeeId": "IA-1024",
        "date": "2026-11-09",
        "status": "late",
        "checkIn": "10:12",
        "checkOut": "19:05",
    }
    assert days["2026-11-07"]["overtimeMinutes"] == 120
    assert days["2026-11-04"]["overtimeMinutes"] == 150
    assert days["2026-11-06"] == {
        "employeeId": "IA-1024",
        "date": "2026-11-06",
        "status": "weekly_off",
    }
    assert (
        days["2026-11-08"]["status"] == "leave" and days["2026-11-08"]["leaveRequestId"] == "L-0003"
    )
    assert days["2026-11-10"] == {
        "employeeId": "IA-1024",
        "date": "2026-11-10",
        "status": "on_time",
        "checkIn": "09:52",
    }


def test_past_months_are_readable_and_never_fabricated(rahim):
    october = rahim.get("/api/v1/me/attendance?month=2026-10").json()
    assert october["records"] == []
    assert_error(rahim.get("/api/v1/me/attendance"), 422, "validation")
    assert_error(rahim.get("/api/v1/me/attendance?month=2026-1"), 422, "validation")


def test_admin_calendar_pages_roster_by_name(sadia):
    body = sadia.get("/api/v1/admin/attendance?month=2026-11").json()
    assert (body["total"], body["page"], body["pageSize"]) == (27, 1, 10)
    month = body["items"][0]
    names = [e["fullName"] for e in month["employees"]]
    assert len(names) == 10 and names == sorted(names)
    assert set(month["employees"][0]) == {
        "id",
        "fullName",
        "departmentId",
        "avatarTone",
        "weeklyOff",
        "joiningDate",
        "officeStart",
    }
    shown = {e["id"] for e in month["employees"]}
    assert {r["employeeId"] for r in month["records"]} <= shown
    assert len(month["records"]) == 110  # ten historical days plus today's open check-ins

    last = sadia.get("/api/v1/admin/attendance?month=2026-11&page=99").json()
    assert last["page"] == 3 and len(last["items"][0]["employees"]) == 7
    assert_error(sadia.get("/api/v1/admin/attendance?month=2026-11&page=0"), 422, "validation")


def test_admin_calendar_filters(sadia):
    found = sadia.get("/api/v1/admin/attendance?month=2026-11&search=rahim").json()
    assert found["total"] == 1 and found["items"][0]["employees"][0]["id"] == "IA-1024"
    design = sadia.get("/api/v1/admin/attendance?month=2026-11&departmentId=graphic-design").json()
    assert {e["departmentId"] for e in design["items"][0]["employees"]} == {"graphic-design"}
    empty = sadia.get("/api/v1/admin/attendance?month=2026-11&search=nobody").json()
    assert empty["total"] == 0 and empty["items"][0]["employees"] == []


def test_admin_calendar_two_company_isolation(other_company):
    _, admin, _ = other_company
    body = signed_in(admin).get("/api/v1/admin/attendance?month=2026-11").json()
    assert body["total"] == 1 and body["items"][0]["employees"][0]["id"] == "IA-5001"
    assert [r["employeeId"] for r in body["items"][0]["records"]] == ["IA-5001"]


def test_today_status_comes_from_todays_record(sadia, monkeypatch):
    monkeypatch.setattr("attendance.views.business_today", lambda: TODAY)
    emp = employee("IA-1001")
    today = TODAY
    AttendanceRecord.all_companies.update_or_create(
        company_id=emp.company_id,
        employee=emp,
        work_date=today,
        defaults={"status": "on_time", "check_in_at": at(today, "10:25")},
    )
    assert sadia.get("/api/v1/admin/employees/IA-1001").json()["todayStatus"] == "late"
    listed = {e["id"]: e for e in sadia.get("/api/v1/admin/employees").json()}
    assert listed["IA-1001"]["todayStatus"] == "late"
    assert listed["IA-1009"]["todayStatus"] == "leave"  # on leave, no record today
    assert listed["IA-1002"]["todayStatus"] == "on_time"  # active employees are checked in


# --- overtime ---


def test_employee_requests_overtime(rahim, sadia):
    created = post(rahim, "/api/v1/me/overtime", {"date": "2026-11-02", "reason": "Client launch"})
    assert created.status_code == 201
    body = created.json()
    assert (
        body["status"] == "pending" and body["officeEnd"] == "19:00" and body["checkOut"] == "19:04"
    )
    assert body["awarded"] == 0 and "proposedPoints" not in body
    again = post(rahim, "/api/v1/me/overtime", {"date": "2026-11-02", "reason": "Again"})
    assert_error(again, 409, "conflict")
    mine = rahim.get("/api/v1/me/overtime").json()
    assert {e["employeeId"] for e in mine} == {"IA-1024"} and len(mine) == 3


@pytest.mark.parametrize(
    "body",
    [
        {"date": "2026-11-10", "reason": "No check-out"},
        {"date": "2026-11-06", "reason": "Weekly off"},
        {"date": "2099-01-01", "reason": "Future"},
        {"date": "2026-11-02", "reason": ""},
        {"date": "nope", "reason": "x"},
        {"date": "2026-11-02", "reason": "x", "status": "approved"},
    ],
)
def test_overtime_request_validation(rahim, body):
    assert_error(post(rahim, "/api/v1/me/overtime", body), 422, "validation")


def test_admin_approves_time_only(sadia):
    response = post(
        sadia, "/api/v1/admin/overtime/decision", {"ids": ["OT-1"], "status": "approved"}
    )
    assert {"tasks", "overtime", "kpiCandidates"} <= set(response.json())  # WorkData
    rows = {r["id"]: r for r in response.json()["overtime"]}
    assert rows["OT-1"]["status"] == "approved"
    assert rows["OT-1"]["proposedPoints"] == 1 and rows["OT-1"]["kpiStatus"] == "pending"
    assert rows["OT-1"]["awarded"] == 0  # no points applied until KPI review
    assert AuditEvent.all_companies.filter(
        action="overtime.approved", subject_public_id="OT-1"
    ).exists()


def test_reject_and_decided_rows_stay_unchanged(sadia):
    post(sadia, "/api/v1/admin/overtime/decision", {"ids": ["OT-2", "OT-6"], "status": "rejected"})
    rows = {r["id"]: r for r in sadia.get("/api/v1/admin/overtime").json()}
    assert rows["OT-2"]["status"] == "rejected" and "proposedPoints" not in rows["OT-2"]
    assert rows["OT-6"]["status"] == "approved"  # was approved before; unchanged


def test_decision_is_all_or_nothing_and_company_scoped(sadia, other_company):
    bad = post(
        sadia, "/api/v1/admin/overtime/decision", {"ids": ["OT-1", "OT-999"], "status": "approved"}
    )
    assert "ids" in assert_error(bad, 422, "validation")["errors"]
    foreign = post(
        sadia, "/api/v1/admin/overtime/decision", {"ids": ["ot-foreign"], "status": "approved"}
    )
    assert_error(foreign, 422, "validation")
    assert OvertimeEntry.all_companies.get(public_id="OT-1").status == "pending"
    dup = post(
        sadia, "/api/v1/admin/overtime/decision", {"ids": ["OT-1", "OT-1"], "status": "approved"}
    )
    assert_error(dup, 422, "validation")
    status = post(sadia, "/api/v1/admin/overtime/decision", {"ids": ["OT-1"], "status": "maybe"})
    assert_error(status, 422, "validation")


def test_admin_overtime_list_is_company_scoped(sadia, other_company):
    ids = {r["id"] for r in sadia.get("/api/v1/admin/overtime").json()}
    assert "ot-foreign" not in ids and len(ids) == 10
