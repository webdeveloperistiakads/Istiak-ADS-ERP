import datetime as dt
import json

import pytest

from core.tenancy import tenant_context
from payroll import services
from payroll.models import PayrollMonth, SalaryChange, SalaryIncrement
from payroll.salary_fix import convert_zero_base_employees
from people.models import Employee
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


def body(amount, kind="increment", month="2026-11", reason="Review"):
    return {"amount": amount, "changeType": kind, "effectiveMonth": month, "reason": reason}


def base(company, employee, month):
    with tenant_context(company):
        return services.breakdown(employee, month)["base"]


@pytest.fixture
def unset(payroll):
    """The payroll fixture's employee, but with no salary yet."""
    company, admin, employee = payroll
    with tenant_context(company):
        Employee.objects.filter(pk=employee.pk).update(base_salary=0)
        employee.refresh_from_db()
    return company, admin, employee


def test_set_first_then_increment(unset):
    company, admin, employee = unset
    client = signed_in(admin)
    # Nothing but the starting salary is allowed first.
    assert call(client, "post", SET, body(5000)).status_code == 422
    assert call(client, "post", SET, body(30000, "initial", reason="")).status_code == 201
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 30000
    assert call(client, "post", SET, body(5000)).status_code == 201
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 35000
    # Only one starting salary.
    assert call(client, "post", SET, body(1000, "initial", reason="")).status_code == 422


def test_validation_rules(unset):
    company, admin, employee = unset
    client = signed_in(admin)
    call(client, "post", SET, body(30000, "initial", "2026-11", ""))
    assert call(client, "post", SET, body(5000, reason="")).status_code == 422  # reason
    assert call(client, "post", SET, body(0)).status_code == 422
    assert call(client, "post", SET, body(-1)).status_code == 422
    assert call(client, "post", SET, body(1.5)).status_code == 422
    assert call(client, "post", SET, body(40000, "decrement")).status_code == 422  # below 0
    assert call(client, "post", SET, body(30000, "correction")).status_code == 422  # no change
    assert call(client, "post", SET, body(5000, month="2024-12")).status_code == 422  # pre-joining
    assert call(client, "post", SET, {**body(5000), "company_id": "x"}).status_code == 422


def test_employee_gets_403_and_sees_only_their_own_history(unset):
    company, admin, employee = unset
    make_employee(company, "IA-0002", "other.employee")
    call(signed_in(admin), "post", SET, body(30000, "initial", reason=""))
    other_path = "/api/v1/admin/employees/IA-0002/salary-changes"
    assert (
        call(
            signed_in(admin), "post", other_path, body(70000, "correction", reason="Secret")
        ).status_code
        == 201
    )
    own = signed_in(employee.user)
    assert call(own, "post", SET, body(1000)).status_code == 403
    assert call(own, "get", SET).status_code == 403
    assert call(own, "put", "/api/v1/admin/salary-changes/x", body(1)).status_code == 403
    assert call(own, "delete", "/api/v1/admin/salary-changes/x").status_code == 403
    assert call(own, "post", "/api/v1/admin/salary-changes/bulk", {}).status_code == 403
    mine = own.get("/api/v1/me/salary-history").json()
    assert [r["newAmount"] for r in mine] == [30000]
    assert "changedBy" not in mine[0] and "editedBy" not in mine[0]


def test_past_months_unchanged_and_corrections_flow_forward(unset):
    company, admin, employee = unset
    client = signed_in(admin)
    call(client, "post", SET, body(80000, "initial", "2026-10", ""))  # typed wrong
    call(client, "post", SET, body(5000, "increment", "2026-12", "Raise"))
    assert [base(company, employee, m) for m in ("2026-10", "2026-11", "2026-12")] == [
        80000,
        80000,
        85000,
    ]
    initial, raise_ = SalaryChange.all_companies.order_by("pk")
    # Correct the starting salary: the +5,000 raise follows, October..December all update.
    assert (
        call(
            client,
            "put",
            f"/api/v1/admin/salary-changes/{initial.public_id}",
            body(30000, "initial", "2026-10", "Typed wrong"),
        ).status_code
        == 200
    )
    assert [base(company, employee, m) for m in ("2026-10", "2026-11", "2026-12")] == [
        30000,
        30000,
        35000,
    ]
    # Editing the December raise never touches earlier months.
    call(
        client,
        "put",
        f"/api/v1/admin/salary-changes/{raise_.public_id}",
        body(9000, "increment", "2026-12", "More"),
    )
    assert [base(company, employee, m) for m in ("2026-10", "2026-11", "2026-12")] == [
        30000,
        30000,
        39000,
    ]
    rows = client.get(SET).json()
    assert (rows[1]["oldAmount"], rows[1]["newAmount"]) == (30000, 39000)
    assert rows[0]["editedBy"] and rows[0]["editedAt"] and rows[1]["editedBy"]


def test_delete_rules_and_finalized_months(unset):
    company, admin, employee = unset
    client = signed_in(admin)
    call(client, "post", SET, body(30000, "initial", "2026-10", ""))
    call(client, "post", SET, body(5000, "increment", "2026-11", "A"))
    call(client, "post", SET, body(2000, "increment", "2026-12", "B"))
    first, second, third = SalaryChange.all_companies.order_by("pk")
    # The starting salary can only go when nothing builds on it.
    assert (
        call(client, "delete", f"/api/v1/admin/salary-changes/{first.public_id}").status_code == 422
    )
    PayrollMonth.all_companies.filter(month="2026-12").update(status="finalized")
    assert (
        call(client, "delete", f"/api/v1/admin/salary-changes/{third.public_id}").status_code == 409
    )
    assert call(client, "post", SET, body(1000, month="2026-12")).status_code == 409
    PayrollMonth.all_companies.filter(month="2026-12").update(status="open")
    # A middle entry may be deleted; later months shift down by its amount.
    assert (
        call(client, "delete", f"/api/v1/admin/salary-changes/{second.public_id}").status_code
        == 200
    )
    assert base(company, employee, "2026-12") == 32000
    assert (
        call(client, "delete", f"/api/v1/admin/salary-changes/{third.public_id}").status_code == 200
    )
    assert (
        call(client, "delete", f"/api/v1/admin/salary-changes/{first.public_id}").status_code == 200
    )
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 0


def test_legacy_employee_is_converted_on_first_write(payroll):
    company, admin, employee = payroll  # base 30,000 the old way
    client = signed_in(admin)
    assert call(client, "post", SET, body(5000, "increment", "2026-12", "Raise")).status_code == 201
    rows = client.get(SET).json()
    assert [r["changeType"] for r in rows] == ["initial", "increment"]
    assert rows[0]["newAmount"] == 30000 and rows[1]["newAmount"] == 35000
    assert base(company, employee, "2026-11") == 30000


def test_bulk_set_is_all_or_nothing(unset):
    company, admin, employee = unset
    other = make_employee(company, "IA-0002", "other.employee")
    with tenant_context(company):
        Employee.objects.filter(pk=other.pk).update(base_salary=0)
    client = signed_in(admin)
    path = "/api/v1/admin/salary-changes/bulk"
    bad = {
        "effectiveMonth": "2026-11",
        "items": [
            {"employeeId": "IA-0001", "amount": 30000},
            {"employeeId": "IA-9999", "amount": 1},
        ],
    }
    assert call(client, "post", path, bad).status_code == 404
    assert SalaryChange.all_companies.count() == 0
    ok = {
        "effectiveMonth": "2026-11",
        "items": [
            {"employeeId": "IA-0001", "amount": 30000},
            {"employeeId": "IA-0002", "amount": 41000},
        ],
    }
    assert call(client, "post", path, ok).status_code == 201
    assert sorted(SalaryChange.all_companies.values_list("new_amount", flat=True)) == [30000, 41000]
    # Anyone who already has a salary is refused.
    assert call(client, "post", path, ok).status_code == 422


def test_data_fix_turns_the_first_increment_into_the_starting_salary(unset):
    company, admin, employee = unset
    SalaryIncrement.all_companies.create(
        company=company,
        public_id="inc-a",
        employee=employee,
        amount=80000,
        effective_date=dt.date(2026, 11, 3),
        reason="Starting",
        created_by=admin,
        idempotency_key="a",
    )
    SalaryIncrement.all_companies.create(
        company=company,
        public_id="inc-b",
        employee=employee,
        amount=5000,
        effective_date=dt.date(2026, 12, 1),
        reason="Raise",
        created_by=admin,
        idempotency_key="b",
    )
    args = (Employee.all_companies, SalaryIncrement.all_companies, SalaryChange.all_companies)

    class M:  # the helper reads `.objects`
        def __init__(self, manager):
            self.objects = manager

    models = [M(m) for m in args]
    assert convert_zero_base_employees(*models, dry_run=True) == [("IA-0001", 80000, "2026-11")]
    assert SalaryChange.all_companies.count() == 0
    assert [c[0] for c in convert_zero_base_employees(*models)] == ["IA-0001"]
    rows = list(SalaryChange.all_companies.order_by("effective_month"))
    assert [(r.change_type, r.new_amount) for r in rows] == [
        ("initial", 80000),
        ("increment", 85000),
    ]
    assert convert_zero_base_employees(*models) == []  # idempotent
    assert base(company, employee, "2026-11") == 80000
    assert base(company, employee, "2026-12") == 85000


def test_employee_form_salary_records_history(payroll):
    from people import services as people

    company, admin, employee = payroll
    client = signed_in(admin)
    call(client, "post", SET, body(1000, "increment", "2026-11", "X"))  # now 31,000
    with tenant_context(company):
        request = type("R", (), {"user": admin})()
        people._record_form_salary(request, employee, 31000)  # unchanged: nothing
        assert SalaryChange.objects.count() == 2
        people._record_form_salary(request, employee, 40000)
        assert SalaryChange.objects.order_by("pk").last().change_type == "correction"
        from attendance.policy import business_today

        last = SalaryChange.objects.order_by("pk").last()
        assert (last.effective_month, last.new_amount) == (
            business_today().strftime("%Y-%m"),
            40000,
        )


def test_deleting_the_converted_starting_salary_does_not_bring_the_old_increments_back(unset):
    company, admin, employee = unset
    SalaryIncrement.all_companies.create(
        company=company,
        public_id="inc-a",
        employee=employee,
        amount=80000,
        effective_date=dt.date(2026, 11, 3),
        reason="Starting",
        created_by=admin,
        idempotency_key="a",
    )
    client = signed_in(admin)
    # First write converts the legacy data: the 80,000 increment is the starting salary.
    assert call(client, "post", SET, body(5000, "increment", "2026-12", "Raise")).status_code == 201
    rows = client.get(SET).json()
    assert [(r["changeType"], r["newAmount"]) for r in rows] == [
        ("initial", 80000),
        ("increment", 85000),
    ]
    admin_data = client.get("/api/v1/admin").json()
    assert admin_data["increments"] == []  # hidden once converted
    for row in reversed(rows):
        assert (
            call(client, "delete", f"/api/v1/admin/salary-changes/{row['id']}").status_code == 200
        )
    assert client.get("/api/v1/admin/employees/IA-0001").json()["baseSalary"] == 0
