"""Dev-only salary fixtures from mock/data/admin-c.ts. No seeded finalized months."""

import datetime as dt
from decimal import Decimal

from accounts.models import User
from attendance.models import SourceCorrectionFlag
from payroll.models import PayrollEmployeeSnapshot, PayrollMonth, SalaryIncrement
from people.models import Employee

INCREMENTS = [
    ("I-R1", "IA-1024", "2026-01-01", 4000, "Annual increment"),
    ("I-R2", "IA-1024", "2025-07-01", 4000, "Probation confirmed"),
    *[
        (
            f"I-{index}",
            code,
            "2026-07-01" if index % 2 == 0 else "2026-01-01",
            amount,
            "Annual increment",
        )
        for index, (code, amount) in enumerate(
            [
                ("IA-1001", 5000),
                ("IA-1007", 6000),
                ("IA-1003", 4000),
                ("IA-1015", 3000),
                ("IA-1002", 4000),
                ("IA-1013", 3000),
                ("IA-1009", 2000),
                ("IA-1011", 2000),
            ]
        )
    ],
]


def clear_payroll(company):
    """Only called by DEBUG-gated seed_demo, which explicitly resets the demo company."""
    for model in (SourceCorrectionFlag, PayrollEmployeeSnapshot, PayrollMonth, SalaryIncrement):
        model.all_companies.filter(company_id=company.pk).delete()


def seed_salary(company):
    admin = User.objects.get(company_id=company.pk, username="sadia.karim")
    employees = {e.employee_code: e for e in Employee.all_companies.filter(company_id=company.pk)}
    # The mock roster stores November's salary. Persist a baseline, keeping the same projection.
    applied = {}
    for key, code, effective, amount, reason in INCREMENTS:
        SalaryIncrement.all_companies.create(
            company=company,
            public_id=key,
            employee=employees[code],
            amount=Decimal(amount),
            effective_date=dt.date.fromisoformat(effective),
            reason=reason,
            created_by=admin,
        )
        applied[code] = applied.get(code, Decimal(0)) + Decimal(amount)
    for code, total in applied.items():
        employee = employees[code]
        employee.base_salary -= total
        employee.save(update_fields=["base_salary", "updated_at"])
    return len(INCREMENTS)
