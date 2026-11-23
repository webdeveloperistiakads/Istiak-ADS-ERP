import datetime as dt
import json
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.utils import timezone

from attendance.models import AttendanceRecord, LeaveRequest, SourceCorrectionFlag
from core.tenancy import tenant_context
from kpi import services as kpi
from kpi.models import KpiCandidate, KpiRule, PointEntry
from payroll import services
from payroll.models import SalaryIncrement
from tests.conftest import csrf_headers, make_employee, make_user, post, signed_in

pytestmark = pytest.mark.django_db


def send(client, path, data, key="test-key"):
    client.get("/api/v1/auth/csrf")
    return client.post(
        path,
        json.dumps(data),
        content_type="application/json",
        HTTP_IDEMPOTENCY_KEY=key,
        **csrf_headers(client),
    )


def test_increment_validation_idempotency_and_projection(payroll):
    company, admin, employee = payroll
    client = signed_in(admin)
    path = "/api/v1/admin/employees/IA-0001/increments"
    body = {"amount": 1000, "effectiveDate": "2026-11-15", "reason": "Annual review"}
    assert send(client, path, body).status_code == 201
    assert send(client, path, body).status_code == 201
    assert send(client, path, {**body, "amount": 2000}).status_code == 409
    with tenant_context(company):
        assert SalaryIncrement.objects.count() == 1
        assert services.salary_at(employee, dt.date(2026, 11, 17)) == 31000
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 31000
    for field, value in [
        ("amount", 0),
        ("amount", True),
        ("amount", 1.2),
        ("amount", 1000001),
        ("reason", "  "),
        ("effectiveDate", "2026-10-31"),
        ("company_id", "foreign"),
    ]:
        assert send(client, path, {**body, field: value}, key="invalid").status_code == 422


def test_finalized_month_blocks_leave_kpi_and_manual_writes(payroll, monkeypatch):
    company, admin, employee = payroll
    client, own = signed_in(admin), signed_in(employee.user)
    day = dt.date(2026, 10, 5)
    with tenant_context(company):
        KpiRule.objects.create(
            public_id="late",
            name="Late",
            event="check_in",
            condition="late_minutes",
            threshold=10,
            direction="deduct",
            points=1,
            max_per_day=5,
            enabled=True,
        )
        candidates = []
        for index in range(2):
            candidates += kpi.evaluate_event(
                employee=employee,
                key=f"late-{index}",
                date=day,
                event="check_in",
                condition="late_minutes",
                value=20,
            )
        leave = LeaveRequest.objects.create(
            public_id="leave",
            employee=employee,
            from_date=day,
            to_date=day,
            reason="PL",
            requested_at=timezone.now(),
        )
        services.finalize(SimpleNamespace(user=admin), "2026-10", "final")
    assert (
        post(
            own, "/api/v1/me/leave", {"from": "2026-09-30", "to": "2026-10-01", "reason": "PL"}
        ).status_code
        == 409
    )
    assert (
        post(
            client, f"/api/v1/admin/leave/{leave.public_id}/decision", {"status": "approved"}
        ).status_code
        == 409
    )
    assert (
        post(
            client,
            f"/api/v1/admin/kpi/candidates/{candidates[0].public_id}/decision",
            {"status": "approved"},
        ).status_code
        == 409
    )
    # The contract permits rejection after finalization; it cannot affect salary.
    assert (
        post(
            client,
            f"/api/v1/admin/kpi/candidates/{candidates[1].public_id}/decision",
            {"status": "rejected", "reason": "No award"},
        ).status_code
        == 200
    )
    monkeypatch.setattr(kpi, "business_today", lambda: day)
    assert (
        send(
            client,
            "/api/v1/admin/points/manual",
            {
                "employeeId": employee.employee_code,
                "direction": "deduct",
                "points": 1,
                "reason": "Adjustment",
                "notify": False,
            },
        ).status_code
        == 409
    )
    with tenant_context(company):
        assert PointEntry.objects.count() == 0
        assert KpiCandidate.objects.get(pk=candidates[0].pk).status == "pending"
        assert LeaveRequest.objects.get(pk=leave.pk).status == "pending"
    assert post(client, "/api/v1/admin/payroll/2026-10/finalize").status_code == 422
    assert post(client, "/api/v1/admin/payroll/2026-11/finalize").status_code == 422


def test_finalization_endpoint_retry_and_tenant_independence(payroll, company_b):
    _, admin, employee = payroll
    foreign_admin = make_user(company_b, "foreign.admin", role="admin")
    foreign = make_employee(company_b, "IA-0001", "foreign.employee")
    foreign.base_salary = Decimal(90000)
    foreign.save()
    path = "/api/v1/admin/payroll/2026-10/finalize"
    client = signed_in(admin)
    response = send(client, path, {}, key="final")
    assert response.status_code == 200
    assert send(client, path, {}, key="final").json() == response.json()
    assert send(client, path, {}, key="other").status_code == 422
    assert send(signed_in(foreign_admin), path, {}, key="final").status_code == 200
    assert signed_in(employee.user).get("/api/v1/me/salary?month=2026-10").json()["base"] == 30000
    assert signed_in(foreign.user).get("/api/v1/me/salary?month=2026-10").json()["base"] == 90000


def test_finalized_provider_correction_is_flagged_and_never_rewrites(payroll):
    from attendance.stellar import FakeStellarClient, Punch
    from attendance.sync import sync_company

    company, admin, employee = payroll
    employee.fingerprint_id = "fp-1"
    employee.save()
    day = dt.date(2026, 10, 5)
    with tenant_context(company):
        original = AttendanceRecord.objects.create(
            employee=employee,
            work_date=day,
            status="on_time",
            check_in_at=dt.datetime(2026, 10, 5, 4, tzinfo=dt.UTC),
        )
        frozen = services.finalize(SimpleNamespace(user=admin), "2026-10", "key")
        original_hash = frozen.source_hash
    punches = [Punch("fp-1", dt.datetime(2026, 10, 5, 3, tzinfo=dt.UTC), event_id="late-evidence")]
    sync_company(company, FakeStellarClient(punches))
    sync_company(company, FakeStellarClient(punches))
    original.refresh_from_db()
    assert original.check_in_at.hour == 4
    frozen.refresh_from_db()
    assert frozen.source_hash == original_hash
    with tenant_context(company):
        assert SourceCorrectionFlag.objects.count() == 1


def test_paid_leave_off_and_monthly_reset(payroll):
    company, _, employee = payroll
    with tenant_context(company):
        for day, status in [
            (dt.date(2026, 10, 1), "on_time"),
            (dt.date(2026, 10, 2), "weekly_off"),
            (dt.date(2026, 10, 5), "on_time"),
            (dt.date(2026, 11, 1), "on_time"),
        ]:
            AttendanceRecord.objects.create(
                employee=employee,
                work_date=day,
                status=status,
                check_in_at=dt.datetime.combine(day, dt.time(5), tzinfo=dt.UTC),
            )
        LeaveRequest.objects.create(
            public_id="pl",
            employee=employee,
            from_date=dt.date(2026, 10, 5),
            to_date=dt.date(2026, 10, 5),
            status="approved",
            reason="PL",
            requested_at=timezone.now(),
        )
        october = services.breakdown(employee, "2026-10")
        assert october["lateDays"] == 1 and october["paidLeaveDays"] == 1
        assert october["lateDeductionDays"] == 0
        assert services.breakdown(employee, "2026-11")["lateDays"] == 1
