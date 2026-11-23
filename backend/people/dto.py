"""Wire JSON for Department, JobRole and Employee (docs/backend/api-contract.md).

camelCase, string IDs.
"""

from decimal import Decimal


def number(value):
    """Decimal/float -> JSON number without a needless ".0" (32000 rather than 32000.0)."""
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def hhmm(value) -> str:
    return value.strftime("%H:%M")


def department_dto(department) -> dict:
    body = {"id": department.public_id, "name": department.name}
    if department.short_name:
        body["shortName"] = department.short_name
    if department.lead_employee_id:
        body["leadId"] = department.lead_employee.employee_code
    return body


def role_dto(role) -> dict:
    return {"id": role.public_id, "name": role.name, "departmentId": role.department.public_id}


def fallback_today_status(employee) -> str:
    """No attendance record today: on_leave -> "leave", otherwise "absent"."""
    return "leave" if employee.status == "on_leave" else "absent"


def employee_dto(employee, *, two_factor_on: bool, today: str | None = None) -> dict:
    from attendance.policy import business_today
    from payroll.services import salary_at

    user = employee.user
    body = {
        "id": employee.employee_code,
        "fullName": user.full_name,
        "username": user.username,
        "departmentId": employee.department.public_id,
        "roleId": employee.job_role.public_id,
        "joiningDate": employee.joining_date.isoformat(),
        "baseSalary": salary_at(employee, business_today()),
        "workingHours": number(employee.working_hours),
        "officeStart": hhmm(employee.office_start),
        "officeEnd": hhmm(employee.office_end),
        "graceMinutes": employee.grace_minutes,
        "weeklyOff": list(employee.weekly_off),
        "status": employee.status,
        "twoFactor": "on" if two_factor_on else "not_set",
        "todayStatus": today or fallback_today_status(employee),
        "avatarTone": user.avatar_tone,
    }
    if employee.fingerprint_id:
        body["fingerprintId"] = employee.fingerprint_id
    if employee.reports_to_id:
        body["reportsTo"] = employee.reports_to.employee_code
    return body
