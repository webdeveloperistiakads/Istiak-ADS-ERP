"""Phase 2: Stellar Fingerprint Attendance integration tests.

Tests cover:
- StellarClient: credentials fallback, log fetching, vendor typo/padding fixes, rate guard.
- Fingerprint sync engine: 4 AM cutoff rule, 120s rapid dedupe, login/logout punch derivation.
- Admin manual edit protection: 'admin_edit' source never overwritten by subsequent syncs.
- Automatic late calculation and overtime generation.
- Employee <-> RAMS username mapping, unmatched holding & retroactive punch assignment.
- Admin manual attendance edit API & audit logging.
- Employee attendance correction requests workflow with notifications.
- Admin fingerprint management APIs (status, employees, link, add/remove, unmatched, sync-now).
- Role-based security & multi-tenancy isolation.
"""

import datetime as dt
import io
import json
import urllib.error
import urllib.request
import zoneinfo
from pathlib import Path
from unittest.mock import patch

import pytest
from django.utils import timezone

from attendance.models import (
    AttendanceCorrection,
    AttendancePunch,
    AttendanceRecord,
    MachineUser,
    OvertimeEntry,
    StellarSyncState,
)
from attendance.scheduler import read_scheduler_status
from attendance.stellar import StellarClient, state_dir
from attendance.sync import (
    dedupe_punches_for_day,
    get_work_date_for_instant,
    link_employee_rams_username,
    rederive_attendance_for_day,
    sync_fingerprints_for_company,
    sync_machine_users_for_company,
)
from core.models import AuditEvent, Company
from core.tenancy import tenant_context
from notifications.models import Notification
from tests.conftest import csrf_headers, make_employee, make_user, signed_in

pytestmark = pytest.mark.django_db
DHAKA_TZ = zoneinfo.ZoneInfo("Asia/Dhaka")


def post_json(client, url, data=None):
    client.get("/api/v1/auth/csrf")
    return client.post(url, data or {}, content_type="application/json", **csrf_headers(client))


def patch_json(client, url, data=None):
    client.get("/api/v1/auth/csrf")
    return client.patch(url, data or {}, content_type="application/json", **csrf_headers(client))


def age_last_request(seconds):
    path = state_dir() / "stellar_last_request.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["at"] -= seconds
    path.write_text(json.dumps(data), encoding="utf-8")


def five_minutes_later():
    """Open the RAMS rate-limit guard and forget what was last sent."""
    (state_dir() / "stellar_last_request.json").unlink(missing_ok=True)


@pytest.fixture
def company(db):
    return Company.objects.create(name="Istiak Ads", slug="istiak-ads")


@pytest.fixture
def other_company(db):
    return Company.objects.create(name="Other Agency", slug="other-agency")


@pytest.fixture
def admin_user(company):
    return make_user(company, "admin.boss", role="admin")


@pytest.fixture
def employee(company):
    emp = make_employee(company, "IA-1001", "john.doe")
    emp.office_start = dt.time(10, 0)
    emp.office_end = dt.time(19, 0)
    emp.working_hours = 8
    emp.grace_minutes = 10
    emp.save()
    return emp


@pytest.fixture
def employee_user(employee):
    return employee.user


# ============================================================================
# D1: StellarClient Unit Tests
# ============================================================================


def test_stellar_client_missing_or_placeholder_credentials(monkeypatch):
    """When env vars are missing or REPLACE_ME, client is safe and unconfigured."""
    monkeypatch.setenv("STELLAR_AUTH_USER", "REPLACE_ME")
    monkeypatch.setenv("STELLAR_AUTH_CODE", "REPLACE_ME")
    monkeypatch.setenv("STELLAR_DEVICE_IDS", "REPLACE_ME")

    client = StellarClient()
    assert client.is_configured() is False

    res = client.fetch_log()
    assert res["status"] == "error"
    assert res["error"] == "credentials_not_configured"

    detail = client.fetch_device_detail()
    assert detail["status"] == "error"
    assert detail["error"] == "credentials_not_configured"

    add = client.add_user("1001", "John Doe")
    assert add["status"] == "error"
    assert add["error"] == "credentials_not_configured"


class MockHttpResponse:
    def __init__(self, data: dict, status: int = 200):
        self._data = json.dumps(data).encode("utf-8")
        self.status = status

    def read(self):
        return self._data

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        pass


def test_stellar_client_fetch_log_fixes_vendor_quirks(monkeypatch):
    """Client handles unpadded time ('8:50:37') and typo 'registraton_id' safely."""
    monkeypatch.setenv("STELLAR_AUTH_USER", "test_user")
    monkeypatch.setenv("STELLAR_AUTH_CODE", "test_secret_code_12345")
    monkeypatch.setenv("STELLAR_DEVICE_IDS", "DEV01,DEV02")

    mock_resp = MockHttpResponse(
        {
            "status": "success",
            "log": [
                {
                    "registraton_id": "1001",  # vendor typo
                    "access_date": "2026-11-23",
                    "access_time": "8:5:9",  # unpadded time
                    "device_name": "Main Entrance",
                    "unit_id": "DEV01",
                },
                {
                    "registration_id": "1002",
                    "access_date": "2026-11-23",
                    "access_time": "18:30:00",
                    "device_name": "Main Entrance",
                    "unit_id": "DEV01",
                },
            ],
        }
    )

    with patch("urllib.request.urlopen", return_value=mock_resp) as mock_urlopen:
        client = StellarClient()
        assert client.is_configured() is True
        result = client.fetch_log()

        assert result["status"] == "success"
        punches = result["punches"]
        assert len(punches) == 2
        # First entry: registration_id normalized and time padded to 08:05:09
        assert punches[0]["rams_username"] == "1001"
        assert punches[0]["punched_at"].strftime("%H:%M:%S") == "08:05:09"

        # Verify payload sent to vendor
        req = mock_urlopen.call_args[0][0]
        sent_payload = json.loads(req.data.decode("utf-8"))
        assert sent_payload["auth_user"] == "test_user"
        assert sent_payload["auth_code"] == "test_secret_code_12345"


@pytest.mark.parametrize("code", [403, 429, 502])
def test_stellar_client_never_retries(monkeypatch, code):
    """A blocked, rate-limited or failing answer is reported once and never re-sent."""
    monkeypatch.setenv("STELLAR_AUTH_USER", "user")
    monkeypatch.setenv("STELLAR_AUTH_CODE", "code")
    monkeypatch.setenv("STELLAR_DEVICE_IDS", "DEV01")

    err = urllib.error.HTTPError(
        url="https://rumytechnologies.com/rams/json_api",
        code=code,
        msg="refused",
        hdrs={},
        fp=io.BytesIO(b'{"message":"blocked"}'),
    )

    with patch("urllib.request.urlopen", side_effect=err) as mock_urlopen:
        res = StellarClient().fetch_log()

    assert (res["status"], res["error"]) == ("error", f"http_{code}")
    assert mock_urlopen.call_count == 1


# ============================================================================
# D2: 4:00 AM Rule & Rapid Punch Deduplication Tests
# ============================================================================


def test_work_date_cutoff_4am_rule():
    """Punches strictly before 04:00 AM belong to the previous work day."""
    # 2026-11-24 02:30 AM Dhaka (+6) -> work date 2026-11-23
    instant_late_night = dt.datetime(2026, 11, 24, 2, 30, 0, tzinfo=DHAKA_TZ)
    assert get_work_date_for_instant(instant_late_night) == dt.date(2026, 11, 23)

    # 2026-11-24 03:59:59 AM Dhaka -> work date 2026-11-23
    instant_just_before = dt.datetime(2026, 11, 24, 3, 59, 59, tzinfo=DHAKA_TZ)
    assert get_work_date_for_instant(instant_just_before) == dt.date(2026, 11, 23)

    # 2026-11-24 04:00:00 AM Dhaka -> work date 2026-11-24
    instant_cutoff = dt.datetime(2026, 11, 24, 4, 0, 0, tzinfo=DHAKA_TZ)
    assert get_work_date_for_instant(instant_cutoff) == dt.date(2026, 11, 24)

    # 2026-11-24 10:00:00 AM Dhaka -> work date 2026-11-24
    instant_morning = dt.datetime(2026, 11, 24, 10, 0, 0, tzinfo=DHAKA_TZ)
    assert get_work_date_for_instant(instant_morning) == dt.date(2026, 11, 24)


def test_dedupe_punches_within_120_seconds(company, employee):
    """Punches within 120s of the prior punch are collapsed."""
    t0 = dt.datetime(2026, 11, 23, 10, 0, 0, tzinfo=DHAKA_TZ)
    t1 = dt.datetime(2026, 11, 23, 10, 1, 0, tzinfo=DHAKA_TZ)  # +60s (within 120s -> dropped)
    t2 = dt.datetime(
        2026, 11, 23, 10, 1, 50, tzinfo=DHAKA_TZ
    )  # +110s from t0 (within 120s -> dropped)
    t3 = dt.datetime(2026, 11, 23, 10, 3, 0, tzinfo=DHAKA_TZ)  # +180s from t0 (kept)

    with tenant_context(company):
        p0 = AttendancePunch.objects.create(
            company=company, employee=employee, punch_time=t0, work_date=dt.date(2026, 11, 23)
        )
        p1 = AttendancePunch.objects.create(
            company=company, employee=employee, punch_time=t1, work_date=dt.date(2026, 11, 23)
        )
        p2 = AttendancePunch.objects.create(
            company=company, employee=employee, punch_time=t2, work_date=dt.date(2026, 11, 23)
        )
        p3 = AttendancePunch.objects.create(
            company=company, employee=employee, punch_time=t3, work_date=dt.date(2026, 11, 23)
        )

        deduped = dedupe_punches_for_day([p0, p1, p2, p3])
        assert len(deduped) == 2
        assert deduped[0].id == p0.id
        assert deduped[1].id == p3.id


# ============================================================================
# D2 & D3: First/Last Punch Derivation, Admin Edit Protection & Late/Overtime
# ============================================================================


def test_first_punch_login_single_punch_still_in_office(company, employee):
    """Single punch = Login, Logout is None (Still in office)."""
    t_login = dt.datetime(2026, 11, 23, 9, 55, 0, tzinfo=DHAKA_TZ)
    with tenant_context(company):
        AttendancePunch.objects.create(
            company=company, employee=employee, punch_time=t_login, work_date=dt.date(2026, 11, 23)
        )

        record = rederive_attendance_for_day(company, employee, dt.date(2026, 11, 23))
        assert record is not None
        assert record.check_in_at == t_login
        assert record.check_out_at is None
        assert record.status == "on_time"
        assert record.source == "fingerprint"


def test_first_and_last_punch_with_automatic_late_and_overtime(company, employee):
    """Office hours: 10:00 - 19:00, grace 10m.
    Login at 10:15 (> 10:10) -> is_late True.
    Logout at 20:30 (> 19:00) -> 90 minutes overtime.
    """
    t_login = dt.datetime(2026, 11, 23, 10, 15, 0, tzinfo=DHAKA_TZ)
    t_mid = dt.datetime(2026, 11, 23, 14, 0, 0, tzinfo=DHAKA_TZ)
    t_logout = dt.datetime(2026, 11, 23, 20, 30, 0, tzinfo=DHAKA_TZ)

    with tenant_context(company):
        for t in (t_login, t_mid, t_logout):
            AttendancePunch.objects.create(
                company=company, employee=employee, punch_time=t, work_date=dt.date(2026, 11, 23)
            )

        record = rederive_attendance_for_day(company, employee, dt.date(2026, 11, 23))
        assert record.check_in_at == t_login
        assert record.check_out_at == t_logout
        assert record.status == "late"
        assert record.source == "fingerprint"

        # Verify overtime entry was created/updated automatically
        ot = OvertimeEntry.objects.filter(
            employee=employee, work_date=dt.date(2026, 11, 23)
        ).first()
        assert ot is not None
        assert ot.minutes == 90
        assert ot.source == "fingerprint"


def test_admin_edit_is_never_overwritten_by_sync(company, employee):
    """When a record has source='admin_edit', subsequent sync operations leave it untouched."""
    work_date = dt.date(2026, 11, 23)
    admin_login = dt.datetime(2026, 11, 23, 9, 30, 0, tzinfo=DHAKA_TZ)
    admin_logout = dt.datetime(2026, 11, 23, 18, 0, 0, tzinfo=DHAKA_TZ)

    with tenant_context(company):
        record = AttendanceRecord.objects.create(
            company=company,
            employee=employee,
            work_date=work_date,
            check_in_at=admin_login,
            check_out_at=admin_logout,
            source="admin_edit",
            edit_reason="Approved special adjustment",
        )

        # Now add conflicting biometric punches
        t_bio = dt.datetime(2026, 11, 23, 11, 0, 0, tzinfo=DHAKA_TZ)
        AttendancePunch.objects.create(
            company=company, employee=employee, punch_time=t_bio, work_date=work_date
        )

        # Re-derive
        res = rederive_attendance_for_day(company, employee, work_date)
        assert res.id == record.id
        assert res.source == "admin_edit"
        assert res.check_in_at == admin_login
        assert res.check_out_at == admin_logout
        assert res.edit_reason == "Approved special adjustment"


# ============================================================================
# D5: RAMS Username Mapping, Unmatched Holding & Retroactive Assignment
# ============================================================================


def test_unmatched_punch_holding_and_retroactive_link(company, employee):
    """Punches for an unlinked registration stay unmatched, then auto-link when mapped."""
    rams_id = "9090"
    t_punch = dt.datetime(2026, 11, 23, 9, 50, 0, tzinfo=DHAKA_TZ)

    with tenant_context(company):
        # Ingest unmatched punch
        punch = AttendancePunch.objects.create(
            company=company,
            rams_username=rams_id,
            punch_time=t_punch,
            work_date=dt.date(2026, 11, 23),
            is_matched=False,
        )
        assert punch.employee is None

        # Link employee to rams_id
        linked_emp = link_employee_rams_username(company, employee, rams_id)
        assert linked_emp.rams_username == rams_id
        assert linked_emp.fingerprint_status == "active"

        # Check retroactive assignment
        punch.refresh_from_db()
        assert punch.is_matched is True
        assert punch.employee == employee

        # Check AttendanceRecord derived
        rec = AttendanceRecord.objects.filter(
            employee=employee, work_date=dt.date(2026, 11, 23)
        ).first()
        assert rec is not None
        assert rec.check_in_at == t_punch
        assert rec.source == "fingerprint"


# ============================================================================
# D4: Admin Attendance Edit API & Audit Logging
# ============================================================================


def test_admin_manual_attendance_edit_api(company, admin_user, employee_user, employee):
    """Admin PATCH /api/v1/admin/attendance/<id>/<date> requires reason and logs audit event."""
    client = signed_in(admin_user)
    work_date = "2026-11-23"

    # Missing reason -> 400
    res = patch_json(
        client,
        f"/api/v1/admin/attendance/{employee.employee_code}/{work_date}",
        {"login_time": "09:45:00"},
    )
    assert res.status_code == 400

    # Successful edit
    res = patch_json(
        client,
        f"/api/v1/admin/attendance/{employee.employee_code}/{work_date}",
        {
            "login_time": "09:45:00",
            "logout_time": "19:15:00",
            "reason": "Machine was offline in morning",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["source"] == "admin_edit"
    assert data["editReason"] == "Machine was offline in morning"
    assert data["editedBy"] == admin_user.full_name

    with tenant_context(company):
        rec = AttendanceRecord.objects.get(employee=employee, work_date=dt.date(2026, 11, 23))
        assert rec.source == "admin_edit"
        assert rec.edit_reason == "Machine was offline in morning"
        assert rec.edited_by == admin_user

        # AuditEvent logged
        audit = AuditEvent.objects.filter(company=company, action="attendance.admin_edit").first()
        assert audit is not None
        assert audit.target_id == employee.employee_code

    # Employee attempting this gets 403
    emp_client = signed_in(employee_user)
    emp_res = patch_json(
        emp_client,
        f"/api/v1/admin/attendance/{employee.employee_code}/{work_date}",
        {"reason": "Hack"},
    )
    assert emp_res.status_code == 403


# ============================================================================
# D4: Attendance Correction Requests Workflow
# ============================================================================


def test_attendance_correction_request_approve_workflow(
    company, admin_user, employee_user, employee
):
    """Employee submits correction -> Admin approves -> record updated with source='admin_edit'."""
    emp_client = signed_in(employee_user)
    admin_client = signed_in(admin_user)

    # 1. Employee submits correction
    payload = {
        "date": "2026-11-23",
        "field": "login",
        "new_time": "09:50",
        "reason": "Forgot fingerprint card",
    }
    res = post_json(emp_client, "/api/v1/me/attendance/corrections", payload)
    assert res.status_code == 201
    cor_id = res.json()["id"]

    with tenant_context(company):
        cor = AttendanceCorrection.objects.get(public_id=cor_id)
        assert cor.status == "pending"
        assert cor.employee == employee

    # 2. Employee views own corrections
    my_cors = emp_client.get("/api/v1/me/attendance/corrections").json()
    assert any(c["id"] == cor_id for c in my_cors)

    # 3. Admin lists corrections
    admin_cors = admin_client.get("/api/v1/admin/attendance/corrections").json()
    assert any(c["id"] == cor_id for c in admin_cors)

    # 4. Admin approves correction
    approve_res = post_json(admin_client, f"/api/v1/admin/attendance/corrections/{cor_id}/approve")
    assert approve_res.status_code == 200
    assert approve_res.json()["status"] == "approved"

    with tenant_context(company):
        cor.refresh_from_db()
        assert cor.status == "approved"
        assert cor.decided_by == admin_user

        # Record updated
        rec = AttendanceRecord.objects.get(employee=employee, work_date=dt.date(2026, 11, 23))
        assert rec.source == "admin_edit"
        assert rec.check_in_at.astimezone(DHAKA_TZ).hour == 9
        assert rec.check_in_at.astimezone(DHAKA_TZ).minute == 50

        # Notification sent to employee
        notif = Notification.objects.filter(company=company).first()
        assert notif is not None
        assert "approved" in notif.title.lower() or "approved" in notif.body.lower()


def test_attendance_correction_request_reject_workflow(
    company, admin_user, employee_user, employee
):
    """Admin rejects correction -> status rejected, notification sent."""
    emp_client = signed_in(employee_user)
    admin_client = signed_in(admin_user)

    res = post_json(
        emp_client,
        "/api/v1/me/attendance/corrections",
        {
            "date": "2026-11-23",
            "field": "logout",
            "new_time": "19:00",
            "reason": "Left on time",
        },
    )
    cor_id = res.json()["id"]

    # Admin rejects
    reject_res = post_json(
        admin_client,
        f"/api/v1/admin/attendance/corrections/{cor_id}/reject",
        {"reason": "No supervisor verification"},
    )
    assert reject_res.status_code == 200
    assert reject_res.json()["status"] == "rejected"

    with tenant_context(company):
        cor = AttendanceCorrection.objects.get(public_id=cor_id)
        assert cor.status == "rejected"
        assert cor.decision_reason == "No supervisor verification"

        notif = Notification.objects.filter(company=company).first()
        assert notif is not None
        assert "rejected" in notif.title.lower() or "rejected" in notif.body.lower()


# ============================================================================
# D6: Admin Fingerprint Management Endpoints & Multi-Tenancy Protection
# ============================================================================


def test_admin_fingerprint_endpoints_rbac(employee_user, admin_user):
    """Employees get 403 on all /api/v1/admin/fingerprint/* endpoints."""
    emp_client = signed_in(employee_user)
    endpoints = [
        ("GET", "/api/v1/admin/fingerprint/status"),
        ("GET", "/api/v1/admin/fingerprint/employees"),
        ("POST", "/api/v1/admin/fingerprint/link"),
        ("POST", "/api/v1/admin/fingerprint/add-to-machine"),
        ("POST", "/api/v1/admin/fingerprint/remove-from-machine"),
        ("GET", "/api/v1/admin/fingerprint/unmatched"),
        ("POST", "/api/v1/admin/fingerprint/sync-now"),
    ]
    for method, url in endpoints:
        if method == "GET":
            res = emp_client.get(url)
        else:
            res = post_json(emp_client, url, {})
        assert res.status_code == 403, f"{method} {url} should return 403 for employee"


def test_admin_fingerprint_management_flows(company, admin_user, employee):
    """Admin can list employees, link employee, check status, and view unmatched."""
    admin_client = signed_in(admin_user)

    # 1. Status
    res = admin_client.get("/api/v1/admin/fingerprint/status")
    assert res.status_code == 200
    assert "configured" in res.json()

    # 2. Employees list
    res = admin_client.get("/api/v1/admin/fingerprint/employees")
    assert res.status_code == 200
    emps = res.json()
    assert len(emps) >= 1
    assert any(e["id"] == employee.employee_code for e in emps)

    # 3. Link
    res = post_json(
        admin_client,
        "/api/v1/admin/fingerprint/link",
        {"employee_id": employee.employee_code, "rams_username": "RAMS-101"},
    )
    assert res.status_code == 200
    employee.refresh_from_db()
    assert employee.rams_username == "RAMS-101"
    assert employee.fingerprint_status == "active"

    # 4. Unmatched
    with tenant_context(company):
        AttendancePunch.objects.create(
            company=company,
            rams_username="UNMATCHED-999",
            punch_time=timezone.now(),
            work_date=timezone.now().date(),
            is_matched=False,
        )
    res = admin_client.get("/api/v1/admin/fingerprint/unmatched")
    assert res.status_code == 200
    unmatched = res.json()
    assert len(unmatched) >= 1
    assert any(u["rams_username"] == "UNMATCHED-999" for u in unmatched)


def test_multi_tenancy_cross_company_isolation(company, other_company, admin_user, employee):
    """Admin from other company cannot edit attendance or link employees from company."""
    other_admin = make_user(other_company, "other.admin", role="admin")
    other_client = signed_in(other_admin)

    # Cross-company attendance edit -> 404
    res = patch_json(
        other_client,
        f"/api/v1/admin/attendance/{employee.employee_code}/2026-11-23",
        {"login_time": "09:00:00", "reason": "Cross company edit"},
    )
    assert res.status_code == 404

    # Cross-company link -> 404
    res = post_json(
        other_client,
        "/api/v1/admin/fingerprint/link",
        {"employee_id": employee.employee_code, "rams_username": "CROSS-123"},
    )
    assert res.status_code == 404


def test_stellar_client_real_rams_fixture_parsing(monkeypatch):
    """Client correctly parses real Stellar RAMS response format (unit_id as device_id, etc.)."""
    monkeypatch.setenv("STELLAR_AUTH_USER", "test_user")
    monkeypatch.setenv("STELLAR_AUTH_CODE", "test_secret_code_12345")
    monkeypatch.setenv("STELLAR_DEVICE_IDS", "DS206855386")

    fixtures_dir = Path(__file__).resolve().parent.parent / "attendance" / "fixtures"
    fixture_path = fixtures_dir / "stellar_rams_real_sample.json"
    raw_fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
    mock_resp = MockHttpResponse(raw_fixture)

    with patch("urllib.request.urlopen", return_value=mock_resp):
        client = StellarClient()
        result = client.fetch_log()

        assert result["status"] == "success"
        punches = result["punches"]
        assert len(punches) == 3
        # Punch 1: unit_id correctly mapped to device_id, time padded
        p1 = punches[0]
        assert p1["access_id"] == "9000101"
        assert p1["rams_username"] == "9001"
        assert p1["device_id"] == "DS206855386"
        assert p1["unit_name"] == "Test Terminal"
        assert p1["punched_at"].strftime("%H:%M:%S") == "08:52:36"

        # Cursor matches highest access_id
        assert result["next_cursor"] == "9000103"


# ============================================================================
# D7: Multi-day Rolling Sync Window Tests (Task 3)
# ============================================================================


def test_sync_server_down_overnight_fetches_yesterday(company, employee):
    """When server was down overnight, sync calculates start_date from last_success_at - 1 day."""
    with tenant_context(company):
        employee.rams_username = "8001"
        employee.save(update_fields=["rams_username"])

        # Simulate last successful sync was yesterday at 15:00 Dhaka
        yesterday_dhaka = (timezone.now().astimezone(DHAKA_TZ) - dt.timedelta(days=1)).date()
        state, _ = StellarSyncState.objects.get_or_create(company=company)
        state.last_success_at = dt.datetime.combine(
            yesterday_dhaka, dt.time(15, 0), tzinfo=DHAKA_TZ
        )
        state.save()

    recorded_kwargs = {}

    class MockRangeClient:
        def is_configured(self):
            return True

        def fetch_log(self, cursor="", start_date=None, end_date=None):
            recorded_kwargs["cursor"] = cursor
            recorded_kwargs["start_date"] = start_date
            recorded_kwargs["end_date"] = end_date
            # Return a punch from yesterday
            punch_dt = dt.datetime.combine(yesterday_dhaka, dt.time(9, 30), tzinfo=DHAKA_TZ)
            return {
                "status": "success",
                "punches": [
                    {
                        "access_id": "80001",
                        "rams_username": "8001",
                        "punched_at": punch_dt,
                        "device_id": "DS206855386",
                        "raw_payload": {},
                    }
                ],
                "next_cursor": "80001",
            }

    res = sync_fingerprints_for_company(company, client=MockRangeClient())
    assert res["status"] == "succeeded"
    assert res["inserted_count"] == 1

    expected_start = (yesterday_dhaka - dt.timedelta(days=1)).isoformat()
    today_dhaka = timezone.now().astimezone(DHAKA_TZ).date().isoformat()
    assert recorded_kwargs["start_date"] == expected_start
    assert recorded_kwargs["end_date"] == today_dhaka

    with tenant_context(company):
        rec = AttendanceRecord.objects.filter(employee=employee, work_date=yesterday_dhaka).first()
        assert rec is not None
        assert rec.check_in_at is not None


def test_sync_late_night_punch_1158pm_lands_on_correct_work_date(company, employee):
    """A punch at 23:58 on Day 1 synced at 00:05 on Day 2 belongs to Day 1's work date."""
    with tenant_context(company):
        employee.rams_username = "8002"
        employee.save(update_fields=["rams_username"])

    day1 = dt.date(2026, 11, 23)
    late_punch_dt = dt.datetime(2026, 11, 23, 23, 58, 0, tzinfo=DHAKA_TZ)

    class MockLateNightClient:
        def is_configured(self):
            return True

        def fetch_log(self, cursor="", start_date=None, end_date=None):
            return {
                "status": "success",
                "punches": [
                    {
                        "access_id": "80002",
                        "rams_username": "8002",
                        "punched_at": late_punch_dt,
                        "device_id": "DS206855386",
                        "raw_payload": {},
                    }
                ],
                "next_cursor": "80002",
            }

    res = sync_fingerprints_for_company(company, client=MockLateNightClient())
    assert res["status"] == "succeeded"
    assert res["inserted_count"] == 1

    with tenant_context(company):
        punch = AttendancePunch.objects.get(provider_person_id="8002")
        assert punch.work_date == day1

        rec = AttendanceRecord.objects.get(employee=employee, work_date=day1)
        # Should record check_in_at or check_out_at on day1
        assert rec.work_date == day1


def test_sync_first_run_capped_at_seven_days(company):
    """First run (no last_success_at) or very stale sync is capped at 7 days."""
    with tenant_context(company):
        state, _ = StellarSyncState.objects.get_or_create(company=company)
        state.last_success_at = None
        state.save()

    recorded_kwargs = {}

    class MockFirstRunClient:
        def is_configured(self):
            return True

        def fetch_log(self, cursor="", start_date=None, end_date=None):
            recorded_kwargs["start_date"] = start_date
            recorded_kwargs["end_date"] = end_date
            return {"status": "success", "punches": [], "next_cursor": ""}

    sync_fingerprints_for_company(company, client=MockFirstRunClient())
    today_dhaka = timezone.now().astimezone(DHAKA_TZ).date()
    expected_start = (today_dhaka - dt.timedelta(days=7)).isoformat()
    assert recorded_kwargs["start_date"] == expected_start
    assert recorded_kwargs["end_date"] == today_dhaka.isoformat()

    # Also test that a stale sync (e.g. 30 days ago) is capped at 7 days
    with tenant_context(company):
        state.last_success_at = timezone.now() - dt.timedelta(days=30)
        state.save()

    sync_fingerprints_for_company(company, client=MockFirstRunClient())
    assert recorded_kwargs["start_date"] == expected_start


def test_unmatched_punch_mapping_grouping_and_fuzzy_suggestion(company, admin_user):
    """Unmatched punches are grouped with machine info, fuzzy suggested, and derived on assign."""
    admin_client = signed_in(admin_user)

    with tenant_context(company):
        emp = make_employee(company, "IA-9001", "creative.user")
        emp.user.full_name = "Test User A"
        emp.user.save(update_fields=["full_name"])

        # 2 unmatched punches on 2026-11-23 for registration_id "9001"
        t_in = dt.datetime(2026, 11, 23, 9, 15, 0, tzinfo=DHAKA_TZ)
        t_out = dt.datetime(2026, 11, 23, 18, 30, 0, tzinfo=DHAKA_TZ)
        AttendancePunch.objects.create(
            company=company,
            provider_person_id="9001",
            provider_device_id="DS206855386",
            punched_at=t_in,
            raw_payload={"user_name": "Test User A", "department": "Creative"},
        )
        AttendancePunch.objects.create(
            company=company,
            provider_person_id="9001",
            provider_device_id="DS206855386",
            punched_at=t_out,
            raw_payload={"user_name": "Test User A", "department": "Creative"},
        )

    # 1. Check unmatched API
    res = admin_client.get("/api/v1/admin/fingerprint/unmatched")
    assert res.status_code == 200
    unmatched = res.json()
    group = next((u for u in unmatched if u["registration_id"] == "9001"), None)
    assert group is not None
    assert group["user_name"] == "Test User A"
    assert group["department"] == "Creative"
    assert group["punch_count"] == 2
    assert group["suggested_employee"] is not None
    assert group["suggested_employee"]["id"] == emp.employee_code
    assert group["suggested_employee"]["name"] == "Test User A"

    # 2. Assign to employee
    link_res = post_json(
        admin_client,
        "/api/v1/admin/fingerprint/link",
        {"employee_id": emp.employee_code, "rams_username": "9001"},
    )
    assert link_res.status_code == 200
    assert link_res.json()["linked_punches"] == 2

    # 3. Attendance was rederived for 2026-11-23
    with tenant_context(company):
        rec = AttendanceRecord.objects.filter(employee=emp, work_date=dt.date(2026, 11, 23)).first()
        assert rec is not None
        assert rec.check_in_at == t_in
        assert rec.check_out_at == t_out

    # 4. Unmatched list is now empty for 9001
    res_after = admin_client.get("/api/v1/admin/fingerprint/unmatched")
    assert res_after.status_code == 200
    assert not any(u["registration_id"] == "9001" for u in res_after.json())


def test_sync_stellar_command_concurrency_lock():
    """If another sync is currently running, sync_stellar exits gracefully with skip message."""
    import io
    import tempfile

    from django.core.management import call_command
    from filelock import FileLock

    lock_path = Path(tempfile.gettempdir()) / "stellar_sync.lock"
    held_lock = FileLock(lock_path, timeout=0)
    held_lock.acquire()
    try:
        out = io.StringIO()
        call_command("sync_stellar", stdout=out)
        output = out.getvalue()
        assert "Stellar sync is already running; skipping." in output
    finally:
        held_lock.release()


def test_admin_fingerprint_machine_users_view(company, admin_user, employee_user, employee):
    """Machine users endpoint lists enrolled terminal users and suggests matches."""
    with tenant_context(company):
        MachineUser.objects.create(
            company=company,
            registration_id="1024",
            name_on_machine="John Doe",
            department="Engineering",
            device_id="DS206855386",
        )
        MachineUser.objects.create(
            company=company,
            registration_id="9999",
            name_on_machine="Unknown Person",
            department="Design",
            device_id="DS206855386",
        )

    # 1. Non-admin gets 403
    emp_client = signed_in(employee_user)
    res = emp_client.get("/api/v1/admin/fingerprint/machine-users")
    assert res.status_code == 403

    # 2. Admin gets 200 with enrolled users
    admin_client = signed_in(admin_user)
    res = admin_client.get("/api/v1/admin/fingerprint/machine-users")
    assert res.status_code == 200
    data = res.json()
    assert len(data) == 2
    u1 = next(u for u in data if u["registration_id"] == "1024")
    assert u1["name_on_machine"] == "John Doe"
    assert u1["department"] == "Engineering"
    assert u1["suggested_employee"] is not None
    assert u1["suggested_employee"]["id"] == employee.employee_code


def test_admin_fingerprint_today_view(company, admin_user, employee_user, employee):
    """Today attendance view returns summary chips and breakdown lists."""
    now_dhaka = timezone.now().astimezone(DHAKA_TZ)
    today = now_dhaka.date()
    cutoff_time = dt.time(4, 0)
    if now_dhaka.time() < cutoff_time:
        today = today - dt.timedelta(days=1)

    t_in = dt.datetime.combine(today, dt.time(10, 25), tzinfo=DHAKA_TZ)

    with tenant_context(company):
        employee.rams_username = "1001"
        employee.save()
        AttendancePunch.objects.create(
            company=company,
            employee=employee,
            provider_person_id="1001",
            provider_device_id="DS206855386",
            punched_at=t_in,
            raw_payload={"user_name": "John Doe", "department": "Tech"},
        )
        # Rederive so attendance record exists
        rederive_attendance_for_day(company, employee, today)

    # Non-admin gets 403
    emp_client = signed_in(employee_user)
    res = emp_client.get("/api/v1/admin/fingerprint/today")
    assert res.status_code == 403

    # Admin gets 200
    admin_client = signed_in(admin_user)
    res = admin_client.get("/api/v1/admin/fingerprint/today")
    assert res.status_code == 200
    data = res.json()
    assert data["summary"]["present"] >= 1
    punched_in = data["punched_in"]
    p_emp = next((p for p in punched_in if p["registration_id"] == "1001"), None)
    assert p_emp is not None
    assert p_emp["is_late"] is True
    assert p_emp["is_logged_out"] is False
    assert p_emp["office_start"] == "10:00"
    assert isinstance(data["not_punched"], list)
    assert isinstance(data["on_leave"], list)
    assert isinstance(data["off_day"], list)


def test_admin_fingerprint_last_punch_shown_in_employees_view(company, admin_user, employee):
    """Employee list view shows latest punch time in last_punch field."""
    punch_time = dt.datetime(2026, 11, 24, 10, 7, tzinfo=DHAKA_TZ)
    with tenant_context(company):
        employee.rams_username = "1024"
        employee.save()
        AttendancePunch.objects.create(
            company=company,
            employee=employee,
            provider_person_id="1024",
            provider_device_id="DS206855386",
            punched_at=punch_time,
            raw_payload={"user_name": "John Doe"},
        )

    admin_client = signed_in(admin_user)
    res = admin_client.get("/api/v1/admin/fingerprint/employees")
    assert res.status_code == 200
    emps = res.json()
    emp_data = next(e for e in emps if e["id"] == employee.employee_code)
    assert emp_data["last_punch"] is not None
    assert "2026-11-24" in emp_data["last_punch"]


def test_admin_fingerprint_import_history_view(company, admin_user, employee_user):
    """Import history endpoint triggers historical sync."""
    emp_client = signed_in(employee_user)
    res = post_json(emp_client, "/api/v1/admin/fingerprint/import-history", {"days": 7})
    assert res.status_code == 403

    admin_client = signed_in(admin_user)
    with patch(
        "attendance.sync.sync_fingerprints_for_company",
        return_value={"status": "ok", "inserted_count": 42},
    ):
        res = post_json(admin_client, "/api/v1/admin/fingerprint/import-history", {"days": 15})
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["imported_count"] == 42


def test_sync_now_returns_already_running_when_locked(company, admin_user):
    import tempfile

    from filelock import FileLock

    lock_path = Path(tempfile.gettempdir()) / "stellar_sync.lock"
    held = FileLock(lock_path, timeout=0)
    held.acquire()
    try:
        admin_client = signed_in(admin_user)
        res = post_json(admin_client, "/api/v1/admin/fingerprint/sync-now")
        assert res.status_code == 200
        assert res.json()["status"] == "already_running"
    finally:
        held.release()


def test_status_reports_scheduler_active_and_stale_and_run_scheduler_once(
    company, admin_user, monkeypatch
):
    from django.core.management import call_command

    from attendance.scheduler import (
        clear_scheduler_heartbeat,
        write_scheduler_heartbeat,
    )

    clear_scheduler_heartbeat()
    with tenant_context(company):
        StellarSyncState.objects.create(
            company=company,
            last_success_at=timezone.now() - dt.timedelta(minutes=20),
        )

    admin_client = signed_in(admin_user)
    res = admin_client.get("/api/v1/admin/fingerprint/status")
    assert res.status_code == 200
    body = res.json()
    assert body["scheduler_active"] is False
    assert body["stale"] is True
    assert body["sync_interval_minutes"] == 5

    write_scheduler_heartbeat(interval_seconds=300)
    try:
        with tenant_context(company):
            StellarSyncState.objects.filter(company=company).update(
                last_success_at=timezone.now()
            )
        res2 = admin_client.get("/api/v1/admin/fingerprint/status")
        body2 = res2.json()
        assert body2["scheduler_active"] is True
        assert body2["stale"] is False
        assert body2["next_sync_at"] is not None
    finally:
        clear_scheduler_heartbeat()

    called = []
    monkeypatch.setattr(
        "attendance.management.commands.run_stellar_scheduler.call_command",
        lambda name, **kw: called.append(name),
    )
    out = io.StringIO()
    call_command("run_stellar_scheduler", once=True, stdout=out)
    assert called == ["sync_stellar"]


# ============================================================================
# Device safety: reads only, no overwrite, app-only mapping delete
# ============================================================================


@pytest.fixture
def rams_calls(monkeypatch):
    """Configured client whose HTTP calls are captured; yields the operations sent."""
    monkeypatch.setenv("STELLAR_AUTH_USER", "user")
    monkeypatch.setenv("STELLAR_AUTH_CODE", "code")
    monkeypatch.setenv("STELLAR_DEVICE_IDS", "DEV01")
    calls: list[str] = []

    def fake_urlopen(req, timeout=None):
        operation = json.loads(req.data.decode("utf-8"))["operation"]
        calls.append(operation)
        if operation == "fetch_user_list":
            return MockHttpResponse(
                {"user_list": [{"registraton_id": "1034", "username": "Existing Person"}]}
            )
        return MockHttpResponse({"status": "success", "log": []})

    with patch("urllib.request.urlopen", side_effect=fake_urlopen):
        yield calls


def test_sync_sends_only_read_operations(company, admin_user, rams_calls):
    admin_client = signed_in(admin_user)
    sync_fingerprints_for_company(company)
    age_last_request(302)
    post_json(admin_client, "/api/v1/admin/fingerprint/sync-now")
    age_last_request(302)
    post_json(admin_client, "/api/v1/admin/fingerprint/import-history", {"days": 7})
    assert rams_calls == ["fetch_log", "fetch_user_list", "fetch_log"]


def test_one_sync_sends_one_request_and_user_list_takes_its_own_turn(company, rams_calls):
    sync_fingerprints_for_company(company)
    assert rams_calls == ["fetch_log"]

    age_last_request(302)
    res = sync_fingerprints_for_company(company)
    assert rams_calls == ["fetch_log", "fetch_user_list"]
    assert "user list" in res["message"]

    age_last_request(302)
    sync_fingerprints_for_company(company)
    assert rams_calls == ["fetch_log", "fetch_user_list", "fetch_log"]


def test_failing_user_list_does_not_starve_punches(company, rams_calls, monkeypatch):
    def failing_user_list(self):
        self._post({"operation": "fetch_user_list"})
        return {"status": "error", "error": "network_error"}

    monkeypatch.setattr(StellarClient, "fetch_user_list", failing_user_list)
    for _ in range(4):
        sync_fingerprints_for_company(company)
        age_last_request(302)
    assert rams_calls == ["fetch_log", "fetch_user_list", "fetch_log", "fetch_user_list"]


def test_guard_blocks_a_second_request_within_five_minutes(company, admin_user, rams_calls):
    assert sync_fingerprints_for_company(company)["status"] == "succeeded"

    res = post_json(signed_in(admin_user), "/api/v1/admin/fingerprint/sync-now").json()

    assert res["error"] == "rate_limited"
    assert f"Retry at {res['retry_at']} (Dhaka)" in res["message"]
    assert StellarClient().add_user("2000")["error"] == "rate_limited"
    age_last_request(299)
    assert StellarClient().fetch_log()["error"] == "rate_limited"
    assert rams_calls == ["fetch_log"]
    assert StellarSyncState.all_companies.get(company=company).last_error == ""

    age_last_request(3)
    assert StellarClient().fetch_log()["status"] == "success"
    assert rams_calls == ["fetch_log", "fetch_log"]


def test_status_never_calls_rams_and_shows_stored_devices(company, admin_user, rams_calls):
    with tenant_context(company):
        AttendancePunch.objects.create(
            company=company,
            provider_person_id="1034",
            provider_device_id="DEV01",
            punched_at=timezone.now(),
            raw_payload={"unit_name": "Front Door"},
        )

    body = signed_in(admin_user).get("/api/v1/admin/fingerprint/status").json()

    assert rams_calls == []
    assert body["enabled"] is True
    assert [(d["device_id"], d["unit_name"]) for d in body["devices"]] == [("DEV01", "Front Door")]


def test_disabled_stellar_makes_no_calls(company, admin_user, employee, rams_calls, settings):
    from django.core.management import call_command

    sync_machine_users_for_company(company)
    five_minutes_later()
    rams_calls.clear()
    settings.STELLAR_CLIENT = "disabled"
    client = signed_in(admin_user)

    assert client.get("/api/v1/admin/fingerprint/status").json()["enabled"] is False
    res = post_json(client, "/api/v1/admin/fingerprint/sync-now").json()
    assert res["message"] == "Stellar is disabled."
    res = post_json(client, "/api/v1/admin/fingerprint/import-history", {"days": 7}).json()
    assert (res["success"], res["message"]) == (False, "Stellar is disabled.")
    assert add_to_machine(admin_user, employee, "2000").status_code == 409
    sync_machine_users_for_company(company, force=True)
    StellarClient().fetch_device_detail()
    out = io.StringIO()
    call_command("sync_stellar", "--company", "istiak-ads", stdout=out)
    call_command("run_stellar_scheduler", once=True, company="istiak-ads", stdout=out)

    assert "Stellar is disabled" in out.getvalue()
    assert rams_calls == []


def test_rams_without_credentials_is_a_clear_message(company, admin_user, settings):
    settings.STELLAR_CLIENT = "rams"
    out = io.StringIO()
    from django.core.management import call_command

    with patch("urllib.request.urlopen") as mock_urlopen:
        res = post_json(signed_in(admin_user), "/api/v1/admin/fingerprint/sync-now")
        assert res.status_code == 200
        assert "STELLAR_AUTH_USER" in res.json()["message"]
        call_command("sync_stellar", stdout=out)
    assert "STELLAR_AUTH_USER" in out.getvalue()
    mock_urlopen.assert_not_called()


def test_sync_stellar_requires_company_when_several_exist(company, other_company, rams_calls):
    from django.core.management import CommandError, call_command

    with pytest.raises(CommandError, match="--company"):
        call_command("sync_stellar", stdout=io.StringIO())
    assert rams_calls == []


def test_cron_run_waits_out_a_nearly_open_guard(company, rams_calls, settings):
    from django.core.management import call_command

    settings.STELLAR_CLIENT = "rams"
    StellarClient().fetch_log()
    age_last_request(300)

    with patch("time.sleep", side_effect=age_last_request) as sleep:
        call_command("sync_stellar", "--company", "istiak-ads", stdout=io.StringIO())

    sleep.assert_called_once()
    assert len(rams_calls) == 2
    status = read_scheduler_status(timezone.now())
    assert status["scheduler_active"] is True


def test_delete_mapping_is_app_only_and_keeps_history(company, admin_user, employee, rams_calls):
    punched_at = dt.datetime(2026, 11, 23, 9, 50, tzinfo=DHAKA_TZ)
    with tenant_context(company):
        punch = AttendancePunch.objects.create(
            company=company, provider_person_id="1034", punched_at=punched_at
        )
        MachineUser.objects.create(company=company, registration_id="1034")
        link_employee_rams_username(company, employee, "1034")

    res = post_json(
        signed_in(admin_user),
        "/api/v1/admin/fingerprint/remove-from-machine",
        {"employee_id": employee.employee_code},
    )

    assert res.status_code == 200
    assert rams_calls == []
    with tenant_context(company):
        employee.refresh_from_db()
        assert (employee.rams_username, employee.fingerprint_id) == ("", "")
        assert employee.fingerprint_status == "not_linked"
        assert MachineUser.objects.get(registration_id="1034").employee is None
        punch.refresh_from_db()
        assert punch.employee == employee
        assert AttendanceRecord.objects.filter(employee=employee).count() == 1


def add_to_machine(admin_user, employee, username):
    with tenant_context(employee.company):
        employee.rams_username = username
        employee.save(update_fields=["rams_username"])
    return post_json(
        signed_in(admin_user),
        "/api/v1/admin/fingerprint/add-to-machine",
        {"employee_id": employee.employee_code},
    )


@pytest.mark.parametrize(
    ("username", "status", "expected_calls"),
    [
        ("1034", 409, []),
        ("existing person", 409, []),
        ("2000", 200, ["add_user"]),
    ],
)
def test_add_to_machine_never_overwrites(
    company, admin_user, employee, rams_calls, username, status, expected_calls
):
    sync_machine_users_for_company(company)
    five_minutes_later()
    rams_calls.clear()

    res = add_to_machine(admin_user, employee, username)

    assert res.status_code == status
    assert rams_calls == expected_calls


def test_add_to_machine_does_not_send_the_same_id_twice(company, admin_user, employee, rams_calls):
    sync_machine_users_for_company(company)
    five_minutes_later()
    rams_calls.clear()

    assert add_to_machine(admin_user, employee, "2000").status_code == 200
    assert add_to_machine(admin_user, employee, "2000").status_code == 409
    assert rams_calls == ["add_user"]


@pytest.mark.parametrize("age", [None, dt.timedelta(minutes=71)])
def test_add_to_machine_refuses_missing_or_stale_user_list(
    company, admin_user, employee, rams_calls, age
):
    if age:
        sync_machine_users_for_company(company)
        StellarSyncState.all_companies.filter(company=company).update(
            last_user_sync_at=timezone.now() - age
        )
        rams_calls.clear()

    assert add_to_machine(admin_user, employee, "2000").status_code == 409
    assert rams_calls == []


def test_rate_limited_add_sends_nothing_and_keeps_the_user_list(
    company, admin_user, employee, rams_calls
):
    sync_machine_users_for_company(company)
    rams_calls.clear()

    res = add_to_machine(admin_user, employee, "2000")

    assert res.status_code == 409
    assert "Retry at" in res.content.decode()
    assert rams_calls == []
    assert StellarSyncState.all_companies.get(company=company).last_user_sync_at is not None


def test_unconfirmed_add_requires_a_new_user_list(
    company, admin_user, employee, rams_calls, monkeypatch
):
    sync_machine_users_for_company(company)
    sent = []
    monkeypatch.setattr(
        StellarClient, "add_user", lambda self, name: sent.append(name) or {"status": "error"}
    )

    assert add_to_machine(admin_user, employee, "2000").status_code == 409
    assert add_to_machine(admin_user, employee, "2000").status_code == 409
    assert sent == ["2000"]
    assert StellarSyncState.all_companies.get(company=company).last_user_sync_at is None


def test_empty_user_list_is_not_treated_as_fresh(company, rams_calls, monkeypatch):
    monkeypatch.setattr(
        StellarClient, "fetch_user_list", lambda self: {"status": "success", "users": []}
    )

    sync_machine_users_for_company(company)

    assert StellarSyncState.all_companies.get(company=company).last_user_sync_at is None


def test_add_to_machine_refuses_locally_known_id(company, admin_user, employee, rams_calls):
    with tenant_context(company):
        MachineUser.objects.create(company=company, registration_id="3000")
        employee.rams_username = "3000"
        employee.save(update_fields=["rams_username"])

    res = post_json(
        signed_in(admin_user),
        "/api/v1/admin/fingerprint/add-to-machine",
        {"employee_id": employee.employee_code},
    )

    assert res.status_code == 409
    assert rams_calls == []


def test_add_to_machine_fails_closed_without_user_list(company, admin_user, employee):
    """No synced user list: no false success, status unchanged."""
    with tenant_context(company):
        employee.rams_username = "2000"
        employee.save(update_fields=["rams_username"])

    res = post_json(
        signed_in(admin_user),
        "/api/v1/admin/fingerprint/add-to-machine",
        {"employee_id": employee.employee_code},
    )

    assert res.status_code == 409
    employee.refresh_from_db()
    assert employee.fingerprint_status == "not_linked"


def test_add_user_is_never_retried(monkeypatch):
    monkeypatch.setenv("STELLAR_AUTH_USER", "user")
    monkeypatch.setenv("STELLAR_AUTH_CODE", "code")
    monkeypatch.setenv("STELLAR_DEVICE_IDS", "DEV01")

    with patch("urllib.request.urlopen", side_effect=TimeoutError) as mock_urlopen, patch(
        "time.sleep"
    ):
        assert StellarClient().add_user("2000")["status"] == "error"
    assert mock_urlopen.call_count == 1
