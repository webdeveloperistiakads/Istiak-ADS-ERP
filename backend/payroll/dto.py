"""Money remains Decimal throughout calculation and projection."""

from decimal import Decimal

MONEY_FIELDS = ("base", "bonus", "pointDeductions", "lateDeductions", "dayRate", "net")


def snapshot_row(row):
    return {key: str(value) if isinstance(value, Decimal) else value for key, value in row.items()}


def payroll_row(snapshot):
    return {
        key: Decimal(value) if key in MONEY_FIELDS else value for key, value in snapshot.items()
    }


def change_dto(row, *, admin=True):
    body = {
        "id": row.public_id,
        "employeeId": row.employee.employee_code,
        "amount": row.amount,
        "oldAmount": row.old_amount,
        "newAmount": row.new_amount,
        "changeType": row.change_type,
        "effectiveMonth": row.effective_month,
        "reason": row.reason,
        "createdAt": row.created_at.isoformat(),
    }
    if admin:
        body["changedBy"] = row.changed_by.full_name
        if row.edited_at:
            body["editedBy"] = row.updated_by.full_name if row.updated_by else None
            body["editedAt"] = row.edited_at.isoformat()
    return body


def increment_dto(row):
    return {
        "id": row.public_id,
        "employeeId": row.employee.employee_code,
        "amount": row.amount,
        "effectiveDate": row.effective_date.isoformat(),
        "reason": row.reason,
    }
