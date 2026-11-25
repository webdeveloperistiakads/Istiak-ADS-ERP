"""B4b: paid leave (apply, decide, calendar overlay, notifications) and Stellar sync."""

import datetime as dt
import io

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.core.management import CommandError, call_command
from django.utils import timezone

from accounts.models import User
from attendance.models import AttendancePunch, AttendanceRecord, LeaveRequest, SyncRun
from attendance.policy import business_today, business_tz, monthly_late_summary
from attendance.stellar import FakeStellarClient, Punch, StellarRamsClient, get_client
from attendance.sync import sync_company
from core.models import Company
from notifications.models import Notification, NotificationReceipt
from people.models import Employee
from tests.conftest import csrf_client, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def demo(settings, monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: dt.datetime(2026, 11, 18, 7, tzinfo=dt.UTC))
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
    emp = make_employee(company, "IA-5001", "outsider.one")
    LeaveRequest.all_companies.create(
        company=company,
        public_id="leave-foreign",
        employee=emp,
        from_date=dt.date(2026, 11, 23),
        to_date=dt.date(2026, 11, 23),
        reason="x",
        requested_at=timezone.now(),
    )
    return company, admin, emp


def employee(code):
    return Employee.all_companies.get(employee_code=code)


def at(day, hhmm):
    return dt.datetime.combine(day, dt.time.fromisoformat(hhmm), tzinfo=business_tz())


def apply(client, start, end, reason="Family event", **extra):
    return post(client, "/api/v1/me/leave", {"from": start, "to": end, "reason": reason, **extra})


def decide(client, leave_id, status, reason=""):
    body = {"status": status, "reason": reason} if reason else {"status": status}
    return post(client, f"/api/v1/admin/leave/{leave_id}/decision", body)


# --- access ---


def test_leave_access_rules(sadia, rahim, other_company):
    assert_error(csrf_client().get("/api/v1/me/leave"), 401, "unauthenticated")
    assert_error(csrf_client().get("/api/v1/admin/leave"), 401, "unauthenticated")
    assert_error(sadia.get("/api/v1/me/leave"), 403, "forbidden")
    assert_error(apply(sadia, "2026-11-23", "2026-11-23"), 403, "forbidden")
    assert_error(rahim.get("/api/v1/admin/leave"), 403, "forbidden")
    assert_error(decide(rahim, "L-0006", "approved"), 403, "forbidden")
    assert_error(decide(sadia, "leave-foreign", "approved"), 404, "not_found")
    assert_error(decide(sadia, "L-9999", "approved"), 404, "not_found")


def test_two_company_isolation(sadia, other_company):
    _, admin, _ = other_company
    ids = [r["id"] for r in signed_in(admin).get("/api/v1/admin/leave").json()]
    assert ids == ["leave-foreign"]
    assert "leave-foreign" not in {r["id"] for r in sadia.get("/api/v1/admin/leave").json()}


# --- apply ---


def test_my_leave_newest_first(rahim):
    rows = rahim.get("/api/v1/me/leave").json()
    assert [r["id"] for r in rows] == ["L-0003", "L-0004"]
    assert rows[1] == {
        "id": "L-0004",
        "employeeId": "IA-1024",
        "from": "2026-10-29",
        "to": "2026-10-30",
        "reason": "Trip to Cox's Bazar",
        "type": "paid",
        "status": "rejected",
        "requestedAt": "2026-10-20T05:40:00.000Z",
        "decidedBy": "sadia.karim",
        "decidedAt": "2026-10-21T04:45:00.000Z",
        "decisionReason": "Campaign launch week. Please pick dates after 5 Nov.",
    }


def test_apply_creates_pending_request(rahim):
    response = apply(rahim, "2026-11-23", "2026-11-24", "  Dentist  ")
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "pending" and body["employeeId"] == "IA-1024"
    assert body["reason"] == "Dentist" and body["type"] == "paid"


def test_overlapping_dates_are_rejected(rahim):
    assert apply(rahim, "2026-11-23", "2026-11-25").status_code == 201
    assert_error(apply(rahim, "2026-11-25", "2026-11-26"), 409, "conflict")  # own pending
    assert_error(apply(rahim, "2026-11-08", "2026-11-08"), 409, "conflict")  # approved L-0003


def test_rejected_range_can_be_reapplied(rahim):
    assert apply(rahim, "2026-10-29", "2026-10-30").status_code == 201


@pytest.mark.parametrize(
    ("start", "end", "extra", "field"),
    [
        ("2026-11-09", "2026-11-09", {}, "from"),  # already checked in that day
        ("2026-11-13", "2026-11-13", {}, "from"),  # Friday only: no scheduled day
        ("2026-11-24", "2026-11-23", {}, "to"),
        ("2026-01-01", "2027-01-01", {}, "to"),  # 366 days
        ("2026-02-30", "2026-03-01", {}, "from"),
        ("2026-11-23", "2026-11-23", {"type": "sick"}, "type"),
    ],
)
def test_apply_validation(rahim, start, end, extra, field):
    response = apply(rahim, start, end, **extra)
    assert field in assert_error(response, 422, "validation")["errors"]


def test_apply_needs_a_reason(rahim):
    assert (
        "reason"
        in assert_error(apply(rahim, "2026-11-23", "2026-11-23", " "), 422, "validation")["errors"]
    )


# --- decide ---


def test_approve_writes_decision_and_notification(sadia):
    response = decide(sadia, "L-0006", "approved")
    body = response.json()
    assert body["status"] == "approved" and body["decidedBy"] == "sadia.karim"
    note = Notification.all_companies.get(event_key="leave:L-0006:approved")
    assert note.audience == "employee" and note.related_public_id == "L-0006"
    receipt = NotificationReceipt.all_companies.get(notification=note)
    assert receipt.user.username == "arif.chowdhury" and receipt.read_at is None

    assert decide(sadia, "L-0006", "approved").json() == body  # exact retry is safe
    assert_error(decide(sadia, "L-0006", "rejected", "Changed my mind"), 409, "conflict")
    assert Notification.all_companies.filter(related_public_id="L-0006").count() == 1


def test_reject_needs_reason_and_notifies(sadia):
    assert (
        "reason" in assert_error(decide(sadia, "L-0005", "rejected"), 422, "validation")["errors"]
    )
    rejected = decide(sadia, "L-0005", "rejected", "Quarter close").json()
    assert rejected["status"] == "rejected" and rejected["decisionReason"] == "Quarter close"
    assert Notification.all_companies.filter(event_key="leave:L-0005:rejected").exists()
    assert_error(decide(sadia, "L-0005", "maybe"), 422, "validation")


def test_approve_rechecks_punches(sadia, rahim):
    created = apply(rahim, "2026-11-23", "2026-11-23").json()
    emp = employee("IA-1024")
    day = dt.date(2026, 11, 23)
    AttendanceRecord.all_companies.create(
        company_id=emp.company_id,
        employee=emp,
        work_date=day,
        status="on_time",
        check_in_at=at(day, "10:00"),
    )
    assert_error(decide(sadia, created["id"], "approved"), 422, "validation")


# --- calendars and the late rule ---


def test_approved_leave_shows_on_calendars_rejected_never(rahim, sadia):
    body = rahim.get("/api/v1/me/attendance?month=2026-11").json()
    assert [x["id"] for x in body["leave"]] == ["L-0003"]
    day8 = next(r for r in body["records"] if r["date"] == "2026-11-08")
    assert day8["status"] == "leave" and day8["leaveRequestId"] == "L-0003"
    october = rahim.get("/api/v1/me/attendance?month=2026-10").json()
    assert october["leave"] == []  # L-0004 was rejected

    admin = sadia.get("/api/v1/admin/attendance?month=2026-11&search=rahim").json()
    assert [x["id"] for x in admin["items"][0]["leave"]] == ["L-0003"]


def test_pending_leave_never_on_calendar(rahim):
    apply(rahim, "2026-11-23", "2026-11-23")
    assert [x["id"] for x in rahim.get("/api/v1/me/attendance?month=2026-11").json()["leave"]] == [
        "L-0003"
    ]


def test_approved_leave_does_not_count_as_late(sadia):
    emp = employee("IA-1024")
    assert monthly_late_summary(emp, "2026-11").late_days == 3
    LeaveRequest.all_companies.create(
        company_id=emp.company_id,
        public_id="leave-x",
        employee=emp,
        from_date=dt.date(2026, 11, 3),
        to_date=dt.date(2026, 11, 3),
        reason="x",
        status="approved",
        requested_at=timezone.now(),
    )
    LeaveRequest.all_companies.create(
        company_id=emp.company_id,
        public_id="leave-y",
        employee=emp,
        from_date=dt.date(2026, 11, 5),
        to_date=dt.date(2026, 11, 5),
        reason="x",
        status="rejected",
        requested_at=timezone.now(),
    )
    assert monthly_late_summary(emp, "2026-11").late_days == 2  # rejected 5 Nov still late
    days = {
        r["date"]: r for r in sadia.get("/api/v1/employees/IA-1024/attendance?month=2026-11").json()
    }
    assert days["2026-11-03"]["status"] == "leave" and days["2026-11-05"]["status"] == "late"


def test_today_status_is_leave_when_covered(sadia):
    emp = employee("IA-1001")
    today = business_today()
    LeaveRequest.all_companies.create(
        company_id=emp.company_id,
        public_id="leave-today",
        employee=emp,
        from_date=today,
        to_date=today,
        reason="x",
        status="approved",
        requested_at=timezone.now(),
    )
    assert sadia.get("/api/v1/admin/employees/IA-1001").json()["todayStatus"] == "leave"


def test_admin_leave_filters(sadia):
    def ids(query):
        return [r["id"] for r in sadia.get(f"/api/v1/admin/leave?{query}").json()]

    assert "L-0004" not in ids("month=2026-11")
    assert set(ids("month=2026-12")) == {"L-0005"}  # crosses into December
    assert set(ids("status=pending")) == {"L-0005", "L-0006"}
    assert set(ids("employeeId=IA-1024")) == {"L-0003", "L-0004"}
    assert_error(sadia.get("/api/v1/admin/leave?month=2026-13"), 422, "validation")


# --- Stellar sync ---


def _company():
    return Company.objects.get(slug="istiak-ads-demo")


def _fake(*punches):
    return FakeStellarClient(list(punches))


def test_sync_creates_records_and_is_idempotent():
    emp = employee("IA-1028")  # fingerprint STL-0428
    day = dt.date(2026, 11, 11)
    client = _fake(
        Punch("STL-0428", at(day, "10:16"), event_id="e1"),
        Punch("STL-0428", at(day, "19:03"), event_id="e2"),
        Punch("STL-9999", at(day, "10:00"), event_id="e3"),
    )
    first = sync_company(_company(), client)
    assert (first.status, first.inserted_count, first.unmapped_count) == ("succeeded", 3, 1)
    record = AttendanceRecord.all_companies.get(employee=emp, work_date=day)
    assert record.check_in_at == at(day, "10:16") and record.check_out_at == at(day, "19:03")

    second = sync_company(_company(), client)  # cursor already at the end
    assert second.inserted_count == 0
    SyncRun.all_companies.filter(company_id=_company().company_id).update(cursor_after="")
    third = sync_company(_company(), client)  # replay from the start
    assert (third.inserted_count, third.duplicate_count) == (0, 3)
    assert AttendancePunch.all_companies.count() == 3
    assert AttendanceRecord.all_companies.filter(employee=emp, work_date=day).count() == 1
    unmapped = AttendancePunch.all_companies.get(provider_person_id="STL-9999")
    assert unmapped.employee is None


def test_sync_without_event_ids_dedupes_by_hash():
    day = dt.date(2026, 11, 11)
    client = _fake(Punch("STL-0428", at(day, "10:00")), Punch("STL-0428", at(day, "10:00")))
    run = sync_company(_company(), client)
    assert (run.inserted_count, run.duplicate_count) == (1, 1)


def test_single_punch_leaves_day_open_and_late_is_derived(sadia):
    day = dt.date(2026, 11, 12)
    sync_company(_company(), _fake(Punch("STL-0428", at(day, "10:16"), event_id="only")))
    days = {
        r["date"]: r for r in sadia.get("/api/v1/employees/IA-1028/attendance?month=2026-11").json()
    }
    assert days["2026-11-12"] == {
        "employeeId": "IA-1028",
        "date": "2026-11-12",
        "status": "late",
        "checkIn": "10:16",
    }


def test_sync_leaves_leave_days_alone():
    emp = employee("IA-1009")  # on approved leave 1-14 Nov, record status "leave"
    emp.fingerprint_id = "STL-1009"
    emp.save()
    day = dt.date(2026, 11, 2)
    sync_company(_company(), _fake(Punch("STL-1009", at(day, "10:00"), event_id="lv")))
    assert AttendanceRecord.all_companies.get(employee=emp, work_date=day).check_in_at is None


def test_sync_maps_fingerprints_within_each_company(other_company):
    company, _, outsider = other_company
    outsider.fingerprint_id = "STL-0428"  # same ID in another company
    outsider.save()
    day = dt.date(2026, 11, 11)
    client = _fake(Punch("STL-0428", at(day, "10:00"), event_id="x1"))
    sync_company(_company(), client)
    sync_company(company, client)
    assert AttendanceRecord.all_companies.get(company=company, work_date=day).employee == outsider
    demo_rows = AttendanceRecord.all_companies.filter(company=_company(), work_date=day)
    assert [r.employee.employee_code for r in demo_rows] == ["IA-1028"]


def test_sync_command_uses_fake_client(settings):
    settings.STELLAR_CLIENT = "fake"
    out = io.StringIO()
    call_command("sync_stellar", "--company", "istiak-ads-demo", stdout=out)
    assert "4 new" in out.getvalue() and "1 unmapped" in out.getvalue()
    out = io.StringIO()
    call_command("sync_stellar", "--company", "istiak-ads-demo", stdout=out)
    assert "0 new" in out.getvalue()
    with pytest.raises(CommandError):
        call_command("sync_stellar", "--company", "nope", stdout=io.StringIO())


def test_sync_disabled_and_real_client_not_ready(settings):
    settings.STELLAR_CLIENT = "disabled"
    out = io.StringIO()
    call_command("sync_stellar", stdout=out)
    assert "disabled" in out.getvalue()

    settings.STELLAR_CLIENT = "rams"
    settings.STELLAR_BASE_URL = settings.STELLAR_ACCOUNT = settings.STELLAR_API_KEY = ""
    with pytest.raises(ImproperlyConfigured):
        get_client()
    client = StellarRamsClient(
        base_url="https://example.invalid", account="a", api_key="k", timeout=5
    )
    with pytest.raises(NotImplementedError):
        sync_company(_company(), client)
    assert SyncRun.all_companies.get(provider="stellar_rams").status == "failed"
