"""Authoritative payslip content for the shared report PDF renderer."""

from decimal import Decimal

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from attendance.views import records_for
from core.models import Company
from dashboards.services import SALARY_HISTORY_MONTHS, month_starts
from kpi.services import point_dto, points_qs
from payroll import services
from payroll.models import PayrollMonth


def payslip(employee, month, *, admin=False):
    first, last = services.month_bounds(month)
    available = month_starts(services.business_today(), 12 if admin else SALARY_HISTORY_MONTHS)
    if first not in available or (not admin and first < employee.joining_date.replace(day=1)):
        raise ValidationError({"month": ["Choose a month shown on the salary page."]})
    row = services.breakdown(employee, month)
    frozen = PayrollMonth.objects.filter(month=month, status="finalized").first()
    policy = frozen.policy_snapshot if frozen else services.policy_dto()
    points = (
        frozen.points_snapshot
        if frozen
        else [
            point_dto(p)
            for p in points_qs().filter(employee=employee, entry_date__range=(first, last))
        ]
    )
    points = sorted(
        (p for p in points if p["employeeId"] == employee.employee_code),
        key=lambda p: (p["date"], p["id"]),
    )
    attendance = frozen.attendance_snapshot if frozen else records_for([employee], first, last)
    late_dates = [
        r["date"]
        for r in attendance
        if r["employeeId"] == employee.employee_code and r["status"] == "late"
    ]

    def money(value):
        return f"BDT {Decimal(value):,.2f}"

    def entry(p):
        source = p["source"]
        label = "Manual" if source["kind"] == "manual" else source["ruleName"]
        value = Decimal(p["points"]) * Decimal(policy["pointValue"])
        return (
            f"{p['date']} | {label} | {p['reason']} | "
            f"{p['points']:+} points x {money(policy['pointValue'])} = {money(value)}"
        )

    deductions = [entry(p) for p in points if p["points"] < 0]
    deductions.append(
        f"Late deduction: {money(-row['lateDeductions'])}; "
        f"{row['lateDays']} late days, {row['lateDeductionDays']} salary days deducted "
        f"(every {policy['latesPerDeduction']} lates; base / {policy['salaryDayDivisor']}). "
        f"Dates: {', '.join(late_dates) or 'None'}"
    )
    company = Company.objects.get(pk=employee.company_id)
    return {
        "fileName": f"payslip-{employee.employee_code}-{month}.pdf",
        "company": company.name,
        "title": "Payslip",
        "meta": [
            ["Month", month],
            ["Employee", employee.user.full_name],
            ["ID", employee.employee_code],
            ["Department", employee.department.name],
            ["Role", employee.job_role.name],
            ["Status", "Finalized" if frozen else "Provisional"],
        ],
        "sections": [
            {"heading": "Base salary", "kind": "plain", "lines": [money(row["base"])], "empty": ""},
            {
                "heading": "Additions",
                "kind": "plain",
                "lines": [entry(p) for p in points if p["points"] > 0],
                "empty": "None",
            },
            {"heading": "Deductions", "kind": "plain", "lines": deductions, "empty": "None"},
            {"heading": "Net pay", "kind": "plain", "lines": [money(row["net"])], "empty": ""},
        ],
        "footer": f"Generated {timezone.localtime():%Y-%m-%d %H:%M %Z}",
    }
