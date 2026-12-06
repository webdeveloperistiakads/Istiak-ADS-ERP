import datetime as dt
import json

import pytest

from core.tenancy import tenant_context
from payroll import services
from payroll.models import PayrollMonth, SalaryChange
from tests.conftest import csrf_headers, make_employee, signed_in

pytestmark = pytest.mark.django_db

SET = "/api/v1/admin/employees/IA-0001/salary-changes"


def call(client, method, path, data=None):
    client.get("/api/v1/auth/csrf")
    return getattr(client, method)(
        path,
        json.dumps(data) if data is not None else None,
        content_type="application/json",
        **csrf_headers(client),
    )


def body(amount, kind="edit", month="2026-11", reason="Correction"):
    return {"amount": amount, "changeType": kind, "effectiveMonth": month, "reason": reason}


def net(company, employee, month):
    with tenant_context(company):
        return services.breakdown(employee, month)["net"]


def test_admin_sets_edits_and_history_is_recorded(payroll):
    company, admin, employee = payroll
    client = signed_in(admin)
    response = call(client, "post", SET, body(36000, "increment", reason="Review"))
    assert response.status_code == 201
    rows = response.json()["salaryHistory"]
    assert len(rows) == 1
    assert (rows[0]["oldAmount"], rows[0]["newAmount"]) == (30000, 36000)
    assert rows[0]["changeType"] == "increment" and rows[0]["changedBy"]
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 36000
    with tenant_context(company):
        assert SalaryChange.objects.count() == 1


def test_initial_salary_for_an_employee_with_no_base(payroll):
    company, admin, employee = payroll
    with tenant_context(company):
        employee.base_salary = 0
        employee.save()
    client = signed_in(admin)
    # Initial needs no reason; it can only be used while the salary is 0.
    assert call(client, "post", SET, body(25000, "initial", reason="")).status_code == 201
    assert call(client, "post", SET, body(26000, "initial", reason="")).status_code == 422


def test_validation_rules(payroll):
    company, admin, employee = payroll
    client = signed_in(admin)
    assert call(client, "post", SET, body(36000, "edit", reason="")).status_code == 422  # reason
    assert call(client, "post", SET, body(-1)).status_code == 422
    assert call(client, "post", SET, body(1.5)).status_code == 422
    assert call(client, "post", SET, body(30000)).status_code == 422  # unchanged
    assert call(client, "post", SET, body(20000, "increment")).status_code == 422
    assert call(client, "post", SET, body(40000, "decrement")).status_code == 422
    assert call(client, "post", SET, body(40000, month="2024-12")).status_code == 422  # pre-joining
    assert call(client, "post", SET, {**body(40000), "company_id": "x"}).status_code == 422


def test_employee_gets_403_and_sees_only_their_own_history(payroll):
    company, admin, employee = payroll
    other = make_employee(company, "IA-0002", "other.employee")
    call(signed_in(admin), "post", SET, body(36000, "increment", reason="Review"))
    call(
        signed_in(admin),
        "post",
        "/api/v1/admin/employees/IA-0002/salary-changes",
        body(50000, "increment", reason="Secret"),
    )
    own = signed_in(employee.user)
    assert call(own, "post", SET, body(99999)).status_code == 403
    assert call(own, "get", SET).status_code == 403
    assert call(own, "put", "/api/v1/admin/salary-changes/x", body(1)).status_code == 403
    assert call(own, "delete", "/api/v1/admin/salary-changes/x").status_code == 403
    mine = own.get("/api/v1/me/salary-history").json()
    assert [r["newAmount"] for r in mine] == [36000]
    assert "changedBy" not in mine[0] and "canModify" not in mine[0]
    assert other.employee_code == "IA-0002"


def test_past_months_are_unchanged_and_current_recalculates(payroll):
    company, admin, employee = payroll
    client = signed_in(admin)
    before = {m: net(company, employee, m) for m in ("2026-10", "2026-11", "2026-12")}
    assert before["2026-11"] == 30000
    # Effective December: November and October keep their base.
    assert call(client, "post", SET, body(45000, "increment", "2026-12", "Raise")).status_code == 201
    assert net(company, employee, "2026-10") == before["2026-10"]
    assert net(company, employee, "2026-11") == before["2026-11"]
    assert net(company, employee, "2026-12") == 45000
    # Editing the December entry later still leaves November alone.
    entry = SalaryChange.all_companies.get()
    assert (
        call(
            client, "put", f"/api/v1/admin/salary-changes/{entry.public_id}",
            body(48000, "increment", "2026-12", "Raise 2"),
        ).status_code
        == 200
    )
    assert net(company, employee, "2026-11") == before["2026-11"]
    assert net(company, employee, "2026-12") == 48000
    # An effective-now change recalculates this (open) month.
    assert call(client, "post", SET, body(50000, "increment", "2026-12", "More")).status_code == 201
    assert net(company, employee, "2026-12") == 50000
    assert net(company, employee, "2026-11") == 30000


def test_only_latest_change_can_be_edited_or_deleted_and_not_when_finalized(payroll):
    company, admin, employee = payroll
    client = signed_in(admin)
    call(client, "post", SET, body(32000, "increment", "2026-11", "A"))
    call(client, "post", SET, body(34000, "increment", "2026-12", "B"))
    first, second = SalaryChange.all_companies.order_by("pk")
    assert call(client, "delete", f"/api/v1/admin/salary-changes/{first.public_id}").status_code == 409
    assert (
        call(client, "put", f"/api/v1/admin/salary-changes/{first.public_id}", body(1, "edit")).status_code
        == 409
    )
    history = client.get(SET).json()
    assert [r["canModify"] for r in history] == [False, True]
    # Cannot move a change before the previous one.
    assert (
        call(client, "put", f"/api/v1/admin/salary-changes/{second.public_id}",
             body(34000, "increment", "2026-10", "B")).status_code
        == 422
    )
    # Finalized month: neither add, edit nor delete.
    PayrollMonth.all_companies.filter(month="2026-12").update(status="finalized")
    assert call(client, "delete", f"/api/v1/admin/salary-changes/{second.public_id}").status_code == 409
    assert call(client, "post", SET, body(35000, "increment", "2026-12", "C")).status_code == 409
    PayrollMonth.all_companies.filter(month="2026-12").update(status="open")
    assert call(client, "delete", f"/api/v1/admin/salary-changes/{second.public_id}").status_code == 200
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 32000
    assert dt.date(2026, 12, 1)  # keep the import used


def test_employee_form_base_salary_creates_initial_history(payroll):
    from people import services as people

    company, admin, employee = payroll
    client = signed_in(admin)
    assert call(client, "post", SET, body(31000, "increment", "2026-11", "X")).status_code == 201
    with tenant_context(company):
        people._record_form_salary(
            type("R", (), {"user": admin})(), employee, 31000
        )  # same amount: no new record
        assert SalaryChange.objects.count() == 1
