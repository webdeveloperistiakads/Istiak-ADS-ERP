import datetime as dt
import json
from types import SimpleNamespace

import pytest
from django.utils import timezone

from accounts.crypto import decrypt
from accounts.models import AuthChallenge
from attendance.models import AttendanceRecord
from core.models import AuditEvent, CompanySettings
from core.tenancy import tenant_context
from payroll import services
from tests.conftest import csrf_client, make_user, signed_in
from tests.test_reports import send

pytestmark = pytest.mark.django_db
SECRET = "very-secret-rams-key"


def body(**changes):
    value = {
        "name": "Company A",
        "timezone": "Asia/Dhaka",
        "currency": "BDT",
        "officeStart": "10:00",
        "officeEnd": "19:00",
        "pointValue": 100,
        "latesPerDeduction": 3,
        "salaryDayDivisor": 30,
        "graceMinutes": 10,
        "phone": "",
        "address": "",
        "lateKpiEnabled": False,
        "syncInterval": 15,
        "stellarKey": "not_set",
        "notifications": {"points": True, "complaints": True, "overtime": True},
    }
    value.update(changes)
    return value


def put(client, value):
    return send(client, "PUT", "/api/v1/admin/settings", value)


def reauth(user):
    AuthChallenge.all_companies.filter(user=user).update(
        reauth_purpose="credential_admin",
        reauth_expires_at=timezone.now() + dt.timedelta(minutes=5),
    )


def stellar(client):
    path = "/api/v1/admin/integrations/stellar"
    return send(client, "PUT", path, {"account": "rams-01", "credential": SECRET})


CALLS = [
    ("GET", "/api/v1/admin/settings/company"),
    ("GET", "/api/v1/admin/settings"),
    ("PUT", "/api/v1/admin/settings"),
    ("PUT", "/api/v1/admin/integrations/stellar"),
]


@pytest.mark.parametrize("method,path", CALLS)
def test_signed_out_is_401(method, path):
    assert send(csrf_client(), method, path).status_code == 401


@pytest.mark.parametrize("method,path", CALLS)
def test_employee_cannot_read_or_write_403(payroll, method, path):
    _, _, employee = payroll
    assert send(signed_in(employee.user), method, path, body()).status_code == 403


def test_unknown_settings_routes_404(payroll):
    _, admin, _ = payroll
    assert signed_in(admin).get("/api/v1/admin/settings/missing").status_code == 404


def test_read_update_and_audit_old_to_new(payroll):
    company, admin, _ = payroll
    boss = signed_in(admin)
    assert boss.get("/api/v1/admin/settings/company").json() == {
        "name": "Company A",
        "timezone": "Asia/Dhaka",
        "currency": "BDT",
        "officeStart": "10:00",
        "officeEnd": "19:00",
        "pointValue": 100,
        "latesPerDeduction": 3,
        "salaryDayDivisor": 30,
        "graceMinutes": 10,
    }
    changed = body(
        name="Istiak Ads",
        officeStart="09:30",
        graceMinutes=15,
        pointValue=150,
        notifications={"points": False, "complaints": True, "overtime": True},
    )
    response = put(boss, changed)
    assert response.status_code == 200
    assert response.json()["settings"] == changed and "finalized" in response.json()  # AdminData
    assert boss.get("/api/v1/admin/settings").json() == changed
    assert put(boss, changed).status_code == 200  # no-op: no second audit row
    with tenant_context(company):
        events = list(AuditEvent.objects.filter(action="settings.updated"))
        assert len(events) == 1
        assert events[0].metadata["changes"] == {
            "name": ["Company A", "Istiak Ads"],
            "officeStart": ["10:00", "09:30"],
            "graceMinutes": [10, 15],
            "pointValue": [100, 150],
            "notifications.points": [True, False],
        }
        assert CompanySettings.objects.get().version == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"timezone": "UTC"},
        {"salaryDayDivisor": 31},
        {"graceMinutes": 61},
        {"latesPerDeduction": 0},
        {"pointValue": 10001},
        {"syncInterval": 7},
        {"officeEnd": "09:00"},
        {"stellarKey": SECRET},  # replacement goes through the integration endpoint
        {"extra": True},
    ],
)
def test_invalid_settings_422(payroll, changes):
    _, admin, _ = payroll
    assert put(signed_in(admin), body(**changes)).status_code == 422


def test_stellar_key_is_write_only_encrypted_and_never_logged(payroll):
    company, admin, _ = payroll
    boss = signed_in(admin)
    assert stellar(boss).status_code == 403  # recent reauth required
    reauth(admin)
    response = stellar(boss)
    assert response.json() == {"configured": True}
    assert stellar(boss).status_code == 403  # the grant is one-use
    settings = boss.get("/api/v1/admin/settings").json()
    assert settings["stellarKey"] == "configured"
    assert put(boss, body(stellarKey="configured", phone="0170")).status_code == 200
    with tenant_context(company):
        row = CompanySettings.objects.get()
        assert decrypt(row.stellar_credential_encrypted) == SECRET  # kept, not overwritten
        assert SECRET not in row.stellar_credential_encrypted
        logged = json.dumps([e.metadata for e in AuditEvent.objects.all()])
    assert SECRET not in logged and "replaced" in logged
    for path in ("/api/v1/admin/settings", "/api/v1/admin/settings/company"):
        assert SECRET not in boss.get(path).content.decode()


def test_late_policy_change_leaves_finalized_month_unchanged(payroll):
    company, admin, employee = payroll
    for day in ("2026-10-05", "2026-10-06", "2026-10-07", "2026-11-02", "2026-11-03"):
        date = dt.date.fromisoformat(day)
        AttendanceRecord.all_companies.create(
            company_id=company.pk,
            employee=employee,
            work_date=date,
            status="late",
            check_in_at=dt.datetime.combine(date, dt.time(4, 30), tzinfo=dt.UTC),  # 10:30 Dhaka
            check_out_at=dt.datetime.combine(date, dt.time(13), tzinfo=dt.UTC),
        )
    with tenant_context(company):
        services.finalize(SimpleNamespace(user=admin), "2026-10", "settings-test")
        before = services.breakdown(employee, "2026-10")
        assert before["lateDeductionDays"] == 1
        assert services.breakdown(employee, "2026-11")["lateDeductionDays"] == 0
    assert put(signed_in(admin), body(latesPerDeduction=1)).status_code == 200
    with tenant_context(company):
        assert services.breakdown(employee, "2026-10") == before  # frozen snapshot
        assert services.breakdown(employee, "2026-11")["lateDeductionDays"] == 2


def test_other_company_settings_are_separate(payroll, company_b):
    _, admin, _ = payroll
    put(signed_in(admin), body(graceMinutes=20))
    other = signed_in(make_user(company_b, "other.admin", role="admin"))
    assert other.get("/api/v1/admin/settings/company").json()["graceMinutes"] == 10
    assert other.get("/api/v1/admin/settings").json()["name"] == "Company B"
