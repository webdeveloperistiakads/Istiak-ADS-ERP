"""B7: payroll formula, tenant access, snapshots and shared writer locks."""

import datetime as dt
from decimal import Decimal
from types import SimpleNamespace

import pytest

from attendance.models import AttendanceRecord
from core.tenancy import tenant_context
from payroll import services
from payroll.models import SalaryIncrement
from tests.conftest import make_employee, post, signed_in

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/api/v1/me/salary"),
        ("get", "/api/v1/employees/missing/salary"),
        ("post", "/api/v1/admin/employees/missing/increments"),
        ("post", "/api/v1/admin/payroll/2026-10/finalize"),
    ],
)
def test_all_payroll_endpoints_authenticate_first(method, path):
    from tests.conftest import csrf_client

    client = csrf_client()
    response = client.get(path) if method == "get" else post(client, path)
    assert response.status_code == 401


def test_me_salary_ignores_foreign_owner_filter(payroll, company_b):
    _, _, employee = payroll
    foreign = make_employee(company_b, "IA-0002", "foreign.employee")
    response = signed_in(employee.user).get(f"/api/v1/me/salary?employeeId={foreign.employee_code}")
    assert response.status_code == 200 and response.json()["base"] == 30000


def test_finalization_freezes_policy_and_snapshot_models_are_immutable(payroll):
    from core.models import AppendOnlyError, CompanySettings
    from payroll.models import PayrollEmployeeSnapshot

    company, admin, employee = payroll
    with tenant_context(company):
        row = services.finalize(SimpleNamespace(user=admin), "2026-10", "immutable")
        CompanySettings.objects.create(
            office_start=dt.time(10), office_end=dt.time(19), point_value=200, lates_per_deduction=5
        )
        assert row.policy_snapshot["pointValue"] == 100
        assert row.policy_snapshot["latesPerDeduction"] == 3
        snapshot = PayrollEmployeeSnapshot.objects.get(payroll_month=row)
        for frozen in (row, snapshot):
            with pytest.raises(AppendOnlyError):
                frozen.save()
            with pytest.raises(AppendOnlyError):
                frozen.delete()
        assert services.breakdown(employee, "2026-10")["net"] == 30000


def test_last_calendar_month_does_not_overflow(payroll):
    company, _, employee = payroll
    with tenant_context(company):
        assert services.breakdown(employee, "9999-12")["base"] == 30000


@pytest.mark.parametrize("lates,days", [(0, 0), (2, 0), (3, 1), (5, 1), (6, 2)])
def test_decimal_formula_late_edges(lates, days):
    result = services.calculate_salary(
        Decimal("32000"),
        20,
        7,
        lates,
        {
            "pointValue": 100,
            "latesPerDeduction": 3,
        },
    )
    cut = (Decimal(32000) / 30 * days).quantize(Decimal(1), rounding="ROUND_HALF_UP")
    assert result["lateDeductionDays"] == days
    assert result["net"] == Decimal(33300) - cut
    assert isinstance(result["net"], Decimal)
    if lates == 3:
        assert result["net"] == Decimal(32233)


def test_negative_net_and_round_only_final_cut():
    policy = {"pointValue": 100, "latesPerDeduction": 3}
    assert services.calculate_salary(Decimal("10.50"), 0, 2, 3, policy)["net"] == Decimal("-189.50")
    assert services.calculate_salary(Decimal(32000), 0, 0, 6, policy)["lateDeductions"] == 2133
    assert services.calculate_salary(Decimal(0), 0, 0, 6, policy)["net"] == 0


def test_whole_month_increment_and_daily_employee_projection(payroll):
    company, admin, employee = payroll
    with tenant_context(company):
        SalaryIncrement.objects.create(
            public_id="inc",
            employee=employee,
            amount=Decimal(1000),
            effective_date=dt.date(2026, 11, 25),
            reason="Review",
            created_by=admin,
        )
        assert services.salary_at(employee, dt.date(2026, 11, 17)) == 30000
        assert services.breakdown(employee, "2026-11")["base"] == 31000
        assert services.breakdown(employee, "2026-10")["base"] == 30000


def test_salary_access_and_isolation(payroll, company_b):
    _, admin, employee = payroll
    foreign = make_employee(company_b, "IA-0002", "foreign.employee")
    colleague = make_employee(employee.company, "IA-0003", "colleague")
    path = f"/api/v1/employees/{employee.employee_code}/salary?month=2026-10"
    from tests.conftest import csrf_client

    assert csrf_client().get(path).status_code == 401
    assert signed_in(admin, step="two_factor_setup").get(path).status_code == 401
    assert signed_in(employee.user).get(path).status_code == 200
    assert signed_in(employee.user).get("/api/v1/me/salary?month=2026-10").status_code == 200
    assert signed_in(admin).get("/api/v1/me/salary").status_code == 403
    for code in (foreign.employee_code, colleague.employee_code, "missing"):
        assert signed_in(employee.user).get(f"/api/v1/employees/{code}/salary").status_code == 404
    assert (
        signed_in(admin).get(f"/api/v1/employees/{foreign.employee_code}/salary").status_code == 404
    )
    assert signed_in(admin).get(path).status_code == 200


@pytest.mark.parametrize("month", ["0000-01", "2026-13", "bad", "2026-1"])
def test_invalid_month(payroll, month):
    _, admin, _ = payroll
    assert (
        signed_in(admin).get(f"/api/v1/employees/IA-0001/salary?month={month}").status_code == 422
    )


def test_finalization_freezes_all_inputs_and_retry(payroll):
    company, admin, employee = payroll
    request = SimpleNamespace(user=admin)
    with tenant_context(company):
        AttendanceRecord.objects.create(
            employee=employee,
            work_date=dt.date(2026, 10, 1),
            status="on_time",
            check_in_at=dt.datetime(2026, 10, 1, 5, tzinfo=dt.UTC),
        )
        before = services.breakdown(employee, "2026-10")
        month = services.finalize(request, "2026-10", "retry")
        assert services.finalize(request, "2026-10", "retry").pk == month.pk
        assert month.attendance_snapshot and month.policy_snapshot and month.source_hash
        employee.base_salary = Decimal(90000)
        employee.save()
        assert services.breakdown(employee, "2026-10") == before
        from rest_framework.exceptions import ValidationError

        with pytest.raises(ValidationError):
            services.finalize(request, "2026-10", "new-key")


def test_mutation_role_and_missing_employee(payroll, company_b):
    _, admin, employee = payroll
    foreign = make_employee(company_b, "IA-0002", "foreign.employee")
    path = "/api/v1/admin/employees/missing/increments"
    from tests.conftest import csrf_client

    assert post(csrf_client(), path).status_code == 401
    assert post(signed_in(employee.user), path).status_code == 403
    assert post(signed_in(admin), path).status_code == 404
    path = f"/api/v1/admin/employees/{foreign.employee_code}/increments"
    assert post(signed_in(admin), path).status_code == 404
    assert (
        post(signed_in(employee.user), "/api/v1/admin/payroll/2026-10/finalize").status_code == 403
    )
