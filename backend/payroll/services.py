"""Payroll arithmetic and mutations. Lock company, months sorted, then employees/resources.

The company lock also serializes creation of previously absent month rows. Writers and
finalization use the same lock, including on PostgreSQL's first-ever month transition.
"""

import calendar
import datetime as dt
import hashlib
import json
import re
import uuid
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from attendance.leave import approved_leave, dates, leave_by_day, scheduled
from attendance.policy import LatePolicy, business_today, monthly_late_summary
from core.audit import record_audit
from core.errors import ContractError
from core.models import Company, CompanySettings
from core.tenancy import require_company_id
from kpi.models import PointEntry
from payroll.dto import change_dto, increment_dto, payroll_row, snapshot_row
from payroll.models import PayrollEmployeeSnapshot, PayrollMonth, SalaryChange, SalaryIncrement
from people.models import Employee


def month_bounds(month):
    if not isinstance(month, str) or not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", month):
        raise ValidationError({"month": ["Use a real month (YYYY-MM)."]})
    try:
        year, mon = map(int, month.split("-"))
        return dt.date(year, mon, 1), dt.date(year, mon, calendar.monthrange(year, mon)[1])
    except ValueError as exc:
        raise ValidationError({"month": ["Use a real month (YYYY-MM)."]}) from exc


def lock_months(first, last, *, allow_finalized=False):
    """Must be called inside atomic, before employee/resource locks."""
    Company.objects.select_for_update().get(pk=require_company_id())
    months = sorted({day.strftime("%Y-%m") for day in dates(first, last)})
    rows = []
    for month in months:
        row, _ = PayrollMonth.objects.get_or_create(
            month=month, defaults={"company_id": require_company_id()}
        )
        row = PayrollMonth.objects.select_for_update().get(pk=row.pk)
        if row.status == "finalized" and not allow_finalized:
            raise ContractError(409, "conflict", message="This payroll month is finalized.")
        rows.append(row)
    return rows


def policy_dto():
    settings = CompanySettings.objects.first()
    return {
        "pointValue": int(settings.point_value) if settings else 100,
        "latesPerDeduction": settings.lates_per_deduction if settings else 3,
        "salaryDayDivisor": 30,
        "graceMinutes": settings.grace_minutes if settings else 10,
        "version": settings.version if settings else 1,
    }


def _changes(employee):
    return SalaryChange.objects.filter(employee=employee).order_by("effective_month", "pk")


def salary_at(employee, day):
    """The base salary in force on `day`: the latest salary change effective on or before that
    month, plus any legacy increment dated from that month on. With no change on record yet it is
    the employee's original base plus every increment up to `day`."""
    change = _changes(employee).filter(effective_month__lte=day.strftime("%Y-%m")).last()
    since = {"effective_date__gte": dt.date.fromisoformat(change.effective_month + "-01")} if change else {}
    total = SalaryIncrement.objects.filter(
        employee=employee, effective_date__lte=day, **since
    ).aggregate(total=Sum("amount"))["total"] or Decimal(0)
    return (change.new_amount if change else employee.base_salary) + total


def calculate_salary(base, earned, deducted, lates, policy):
    base = Decimal(base)
    rate = base / Decimal(30)
    cut_days = lates // policy["latesPerDeduction"]
    cut = (rate * cut_days).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    bonus = Decimal(earned) * Decimal(policy["pointValue"])
    deductions = Decimal(deducted) * Decimal(policy["pointValue"])
    return {
        "base": base,
        "bonus": bonus,
        "pointDeductions": deductions,
        "lateDeductionDays": cut_days,
        "lateDeductions": cut,
        "dayRate": rate.quantize(Decimal(1), rounding=ROUND_HALF_UP),
        "net": base + bonus - deductions - cut,
    }


def breakdown(employee, month, *, policy=None):
    first, last = month_bounds(month)
    frozen = PayrollEmployeeSnapshot.objects.filter(
        employee=employee, payroll_month__month=month, payroll_month__status="finalized"
    ).first()
    if frozen:
        return payroll_row(frozen.row_snapshot)
    finalized = PayrollMonth.objects.filter(month=month, status="finalized").exists()
    if finalized:
        raise ContractError(404, "not_found")  # employee wasn't in the finalized roster
    policy = policy or policy_dto()
    points = list(PointEntry.objects.filter(employee=employee, entry_date__range=(first, last)))
    earned = sum(p.points for p in points if p.points > 0)
    deducted = -sum(p.points for p in points if p.points < 0)
    lates = monthly_late_summary(
        employee, month, LatePolicy(policy["graceMinutes"], policy["latesPerDeduction"])
    ).late_days
    covered = leave_by_day(approved_leave([employee.pk], first, last))
    paid = sum(scheduled(employee, day) for pk, day in covered if first <= day <= last)
    return {
        "employeeId": employee.employee_code,
        "lateDays": lates,
        "pointsEarned": earned,
        "pointsDeducted": deducted,
        "paidLeaveDays": paid,
        **calculate_salary(salary_at(employee, last), earned, deducted, lates, policy),
    }


def admin_slice():
    return {
        "salaryHistory": salary_history(),
        "increments": [
            increment_dto(i)
            for i in SalaryIncrement.objects.select_related("employee").order_by(
                "effective_date", "public_id"
            )
        ],
        "finalized": [
            {
                "month": m.month,
                "rows": [
                    payroll_row(r.row_snapshot) for r in m.rows.order_by("employee__employee_code")
                ],
                "policy": m.policy_snapshot,
                "points": m.points_snapshot,
                "attendance": m.attendance_snapshot,
            }
            for m in PayrollMonth.objects.filter(status="finalized").order_by("month")
        ],
    }


def _modifiable(change, latest, finalized):
    return change.pk == latest.get(change.employee_id) and change.effective_month not in finalized


def salary_history(employee=None, *, admin=True):
    rows = SalaryChange.objects.select_related("employee", "changed_by").order_by(
        "created_at", "pk"
    )
    if employee is not None:
        rows = rows.filter(employee=employee)
    rows = list(rows)
    latest = {}
    for row in sorted(rows, key=lambda r: (r.effective_month, r.pk)):
        latest[row.employee_id] = row.pk
    finalized = set(PayrollMonth.objects.filter(status="finalized").values_list("month", flat=True))
    return [change_dto(r, can_modify=_modifiable(r, latest, finalized), admin=admin) for r in rows]


def _month_start(month):
    return dt.date.fromisoformat(month + "-01")


def _validate_change(employee, old, values, *, floor):
    amount, kind, month = Decimal(values["amount"]), values["changeType"], values["effectiveMonth"]
    reason = values.get("reason", "").strip()
    errors = {}
    if month < employee.joining_date.strftime("%Y-%m"):
        errors["effectiveMonth"] = ["The month can't be before the employee joined."]
    elif floor and month < floor:
        errors["effectiveMonth"] = [f"Choose {floor} or later: later changes already exist."]
    if amount == old:
        errors["amount"] = ["That is already the salary."]
    elif kind == "increment" and amount < old:
        errors["amount"] = ["An increment must raise the salary."]
    elif kind == "decrement" and amount > old:
        errors["amount"] = ["A decrement must lower the salary."]
    if kind != "initial" and not reason:
        errors["reason"] = ["A reason is required."]
    if kind == "initial" and old != 0:
        errors["changeType"] = ["The initial salary can only be set once; use Edit."]
    if errors:
        raise ValidationError(errors)
    return reason


def _check_open(month):
    if PayrollMonth.objects.filter(month=month, status="finalized").exists():
        raise ContractError(409, "conflict", message="This payroll month is finalized.")


def set_salary(request, employee, values):
    """Record a new base salary effective from a month. Returns the saved SalaryChange."""
    month = values["effectiveMonth"]
    with transaction.atomic():
        Company.objects.select_for_update().get(pk=require_company_id())
        Employee.objects.select_for_update().get(pk=employee.pk)
        _check_open(month)
        lock_months(_month_start(month), _month_start(month))
        last = _changes(employee).last()
        old = salary_at(employee, month_bounds(max(month, last.effective_month if last else month))[1])
        reason = _validate_change(
            employee, old, values, floor=last.effective_month if last else None
        )
        row = SalaryChange.objects.create(
            public_id=f"salary-{uuid.uuid4().hex[:12]}",
            employee=employee,
            old_amount=old,
            new_amount=values["amount"],
            change_type=values["changeType"],
            effective_month=month,
            reason=reason,
            changed_by=request.user,
        )
        record_audit(
            request,
            action="salary.changed",
            subject_type="employee",
            subject_public_id=employee.employee_code,
            metadata={
                "type": row.change_type,
                "old": str(old),
                "new": str(row.new_amount),
                "month": month,
            },
        )
        return row


def _latest_change(public_id):
    row = SalaryChange.objects.select_related("employee").filter(public_id=public_id).first()
    if row is None:
        raise ContractError(404, "not_found")
    latest = _changes(row.employee).last()
    if latest.pk != row.pk:
        raise ContractError(
            409, "conflict", message="Only the latest salary change can be edited or deleted."
        )
    _check_open(row.effective_month)
    return row


def edit_salary_change(request, public_id, values):
    with transaction.atomic():
        Company.objects.select_for_update().get(pk=require_company_id())
        row = _latest_change(public_id)
        employee = Employee.objects.select_for_update().get(pk=row.employee_id)
        _check_open(values["effectiveMonth"])
        previous = _changes(employee).exclude(pk=row.pk).last()
        reason = _validate_change(
            employee,
            row.old_amount,
            values,
            floor=previous.effective_month if previous else None,
        )
        row.new_amount = values["amount"]
        row.change_type = values["changeType"]
        row.effective_month = values["effectiveMonth"]
        row.reason = reason
        row.save()
        record_audit(
            request,
            action="salary.change_edited",
            subject_type="employee",
            subject_public_id=employee.employee_code,
            metadata={"new": str(row.new_amount), "month": row.effective_month},
        )
        return row


def delete_salary_change(request, public_id):
    with transaction.atomic():
        Company.objects.select_for_update().get(pk=require_company_id())
        row = _latest_change(public_id)
        code = row.employee.employee_code
        row.delete()
        record_audit(
            request,
            action="salary.change_deleted",
            subject_type="employee",
            subject_public_id=code,
            metadata={"month": row.effective_month},
        )


def add_increment(request, employee, values, key):
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "employee": employee.employee_code,
                "amount": str(values["amount"]),
                "effectiveDate": values["effectiveDate"].isoformat(),
                "reason": values["reason"],
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    with transaction.atomic():
        Company.objects.select_for_update().get(pk=require_company_id())
        previous = SalaryIncrement.objects.filter(
            created_by=request.user, idempotency_key=key
        ).first()
        if previous:
            if previous.request_fingerprint != fingerprint:
                raise ContractError(
                    409, "conflict", message="This key was used for another request."
                )
            return previous
        day = values["effectiveDate"]
        if day.strftime("%Y-%m") < business_today().strftime("%Y-%m"):
            raise ValidationError({"effectiveDate": ["Choose a date outside a closed month."]})
        lock_months(day, day)
        Employee.objects.select_for_update().get(pk=employee.pk)
        row = SalaryIncrement.objects.create(
            public_id=f"increment-{uuid.uuid4().hex[:12]}",
            employee=employee,
            amount=values["amount"],
            effective_date=day,
            reason=values["reason"],
            created_by=request.user,
            idempotency_key=key,
            request_fingerprint=fingerprint,
        )
        record_audit(
            request,
            action="salary.incremented",
            subject_type="employee",
            subject_public_id=employee.employee_code,
        )
        return row


def finalize(request, month, key):
    from attendance.views import records_for
    from kpi.services import point_dto, points_qs

    first, last = month_bounds(month)
    with transaction.atomic():
        row = lock_months(first, last, allow_finalized=True)[0]
        if row.status == "finalized":
            if key and key == row.idempotency_key and row.finalized_by_id == request.user.pk:
                return row
            raise ValidationError({"month": ["This month is already finalized."]})
        if month >= business_today().strftime("%Y-%m"):
            raise ValidationError({"month": ["Only closed months can be finalized."]})
        employees = list(Employee.objects.select_for_update().order_by("pk"))
        policy = policy_dto()
        for employee in employees:
            result = breakdown(employee, month, policy=policy)
            PayrollEmployeeSnapshot.objects.create(
                payroll_month=row,
                employee=employee,
                row_snapshot=snapshot_row(result),
                **{
                    field: result[key]
                    for field, key in {
                        "base": "base",
                        "bonus": "bonus",
                        "point_deductions": "pointDeductions",
                        "late_deductions": "lateDeductions",
                        "day_rate": "dayRate",
                        "net": "net",
                        "late_days": "lateDays",
                        "late_deduction_days": "lateDeductionDays",
                        "paid_leave_days": "paidLeaveDays",
                        "points_earned": "pointsEarned",
                        "points_deducted": "pointsDeducted",
                    }.items()
                },
            )
        row.policy_snapshot = policy
        row.points_snapshot = [
            point_dto(p) for p in points_qs().filter(entry_date__range=(first, last))
        ]
        row.attendance_snapshot = records_for(employees, first, last)
        row.source_hash = hashlib.sha256(
            json.dumps(
                {
                    "rows": [r.row_snapshot for r in row.rows.order_by("employee_id")],
                    "policy": policy,
                    "points": row.points_snapshot,
                    "attendance": row.attendance_snapshot,
                },
                sort_keys=True,
            ).encode()
        ).hexdigest()
        row.status, row.finalized_by, row.finalized_at = "finalized", request.user, timezone.now()
        row.idempotency_key = key
        row.save()
        record_audit(
            request,
            action="payroll.finalized",
            subject_type="payroll_month",
            subject_public_id=month,
        )
        return row
