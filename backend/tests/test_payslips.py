import datetime as dt
from decimal import Decimal
from types import SimpleNamespace

import pytest

from attendance.models import AttendanceRecord
from core.tenancy import tenant_context
from kpi.models import PointEntry
from payroll import services
from tests.conftest import csrf_client, make_employee, signed_in

pytestmark = pytest.mark.django_db
OWN = "/api/v1/me/salary/payslip?month=2026-10"


def test_access(payroll, company_b):
    company, admin, employee = payroll
    other = make_employee(company, "IA-0002", "other")
    foreign = make_employee(company_b, "IA-0003", "foreign")
    assert csrf_client().get(OWN).status_code == 401
    assert signed_in(admin, step="two_factor_setup").get(OWN).status_code == 401
    assert signed_in(admin).get(OWN).status_code == 403
    assert signed_in(employee.user).get(OWN).status_code == 200
    for target in (other, foreign):
        path = f"/api/v1/employees/{target.employee_code}/salary/payslip?month=2026-10"
        assert signed_in(employee.user).get(path).status_code == 404
    path = f"/api/v1/employees/{foreign.employee_code}/salary/payslip?month=2026-10"
    assert signed_in(admin).get(path).status_code == 404
    path = f"/api/v1/employees/{employee.employee_code}/salary/payslip?month=2026-10"
    assert signed_in(admin).get(path).json() == signed_in(employee.user).get(OWN).json()


def test_amounts_reasons_and_frozen_status(payroll):
    company, admin, employee = payroll
    with tenant_context(company):
        employee.base_salary = Decimal("32000.50")
        employee.save()
        for key, points, reason, source, rule in [
            ("reward", 7, "Performance reward", "rule", "Quality"),
            ("ot", 3, "Approved overtime", "rule", "Overtime"),
            ("manual", 2, "Extra responsibility", "manual", ""),
            ("cut", -4, "Missing work", "manual", ""),
        ]:
            PointEntry.objects.create(
                public_id=key,
                employee=employee,
                entry_date=dt.date(2026, 10, 1),
                points=points,
                reason=reason,
                source_kind=source,
                rule_name=rule,
                by_name="Admin",
            )
        for day in (1, 2, 3):
            AttendanceRecord.objects.create(
                employee=employee,
                work_date=dt.date(2026, 10, day),
                status="late",
                check_in_at=dt.datetime(2026, 10, day, 5, tzinfo=dt.UTC),
            )
        expected = services.breakdown(employee, "2026-10")
    client = signed_in(employee.user)
    response = client.get(OWN)
    assert response["Cache-Control"] == "private, no-store"
    content = response.json()
    assert ["Status", "Provisional"] in content["meta"]
    assert content["company"] == "Company A"
    assert content["fileName"] == "payslip-IA-0001-2026-10.pdf"
    assert ["Department", "Dept X"] in content["meta"]
    assert ["Role", "Role X"] in content["meta"]
    lines = " ".join(line for s in content["sections"] for line in s["lines"])
    for key in ("base", "net"):
        assert f"BDT {expected[key]:,.2f}" in lines
    assert f"BDT {-expected['lateDeductions']:,.2f}" in lines
    for reason in (
        "Performance reward",
        "Approved overtime",
        "Extra responsibility",
        "Missing work",
    ):
        assert reason in lines
    assert "BDT 700.00" in lines and "BDT -400.00" in lines
    assert "2026-10-01, 2026-10-02, 2026-10-03" in lines
    with tenant_context(company):
        services.finalize(SimpleNamespace(user=admin), "2026-10", "payslip-test")
        employee.base_salary = Decimal(90000)
        employee.save()
        PointEntry.objects.create(
            public_id="later",
            employee=employee,
            entry_date=dt.date(2026, 10, 2),
            points=99,
            reason="Must not leak into frozen PDF",
            source_kind="manual",
        )
    frozen = client.get(OWN).json()
    assert ["Status", "Finalized"] in frozen["meta"]
    assert frozen["sections"] == content["sections"]


@pytest.mark.parametrize("month", ["bad", "2026-13", "2026-12", "2025-10"])
def test_unavailable_months(payroll, month):
    _, admin, employee = payroll
    assert signed_in(employee.user).get(OWN.replace("2026-10", month)).status_code == 422
    path = f"/api/v1/employees/{employee.employee_code}/salary/payslip?month={month}"
    assert signed_in(admin).get(path).status_code == 422


def test_month_windows_and_joining_date(payroll):
    _, admin, employee = payroll
    assert signed_in(employee.user).get(OWN.replace("2026-10", "2026-07")).status_code == 422
    path = f"/api/v1/employees/{employee.employee_code}/salary/payslip?month=2026-07"
    assert signed_in(admin).get(path).status_code == 200
    employee.joining_date = dt.date(2026, 10, 15)
    employee.save()
    assert signed_in(employee.user).get(OWN.replace("2026-10", "2026-09")).status_code == 422
    assert signed_in(employee.user).get(OWN).status_code == 200
