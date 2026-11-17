"""Money remains Decimal throughout calculation and projection."""

from decimal import Decimal

MONEY_FIELDS = ("base", "bonus", "pointDeductions", "lateDeductions", "dayRate", "net")


def snapshot_row(row):
    return {key: str(value) if isinstance(value, Decimal) else value for key, value in row.items()}


def payroll_row(snapshot):
    return {
        key: Decimal(value) if key in MONEY_FIELDS else value for key, value in snapshot.items()
    }


def increment_dto(row):
    return {
        "id": row.public_id,
        "employeeId": row.employee.employee_code,
        "amount": row.amount,
        "effectiveDate": row.effective_date.isoformat(),
        "reason": row.reason,
    }
