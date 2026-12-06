"""Input validation for people (mirrors frontend/src/lib/schemas/people.ts).

Errors collect into {"fieldName": ["message"]} and become 422 `validation`. Unknown keys are
rejected so privileged fields (role, company, ids of other tenants) can never be mass-assigned.
"""

import datetime as dt
import re
import unicodedata
from decimal import Decimal, InvalidOperation

from rest_framework.exceptions import ValidationError

from accounts.security import password_problems
from people.models import WEEKDAYS

ID_RE = re.compile(r"^IA-\d{4}$")
USERNAME_RE = re.compile(r"^[a-z0-9.]+$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

EMPLOYEE_FIELDS = {
    "id",
    "fullName",
    "username",
    "departmentId",
    "roleId",
    "joiningDate",
    "baseSalary",
    "fingerprintId",
    "reportsTo",
    "workingHours",
    "officeStart",
    "officeEnd",
    "graceMinutes",
    "weeklyOff",
    "status",
}


def normalize_name(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).split()).casefold()


class Errors:
    def __init__(self):
        self.errors: dict[str, list[str]] = {}

    def add(self, field: str, message: str) -> None:
        self.errors.setdefault(field, []).append(message)

    def raise_if_any(self) -> None:
        if self.errors:
            raise ValidationError(self.errors)


def _reject_unknown(data: dict, allowed: set[str], errors: Errors) -> None:
    for key in sorted(set(data) - allowed):
        errors.add(key, "This field is not allowed.")


def _text(data, key, errors, *, required=True, max_length=80) -> str:
    value = data.get(key, "")
    if not isinstance(value, str):
        errors.add(key, "Must be text.")
        return ""
    value = value.strip()
    if required and not value:
        errors.add(key, "This field is required.")
    elif len(value) > max_length:
        errors.add(key, f"Use at most {max_length} characters.")
    return value


def _number(data, key, errors, *, low, high, integer=False):
    value = data.get(key)
    if isinstance(value, bool) or not isinstance(value, int | float):
        errors.add(key, "Must be a number.")
        return None
    if integer and not float(value).is_integer():
        errors.add(key, "Must be a whole number.")
        return None
    if not low <= value <= high:
        errors.add(key, f"Must be between {low} and {high}.")
        return None
    return value


def _time(data, key, errors):
    value = data.get(key)
    if not isinstance(value, str) or not TIME_RE.match(value):
        errors.add(key, "Use HH:mm.")
        return None
    return dt.time(int(value[:2]), int(value[3:]))


def validate_name_input(data: dict, *, with_department: bool) -> dict:
    errors = Errors()
    allowed = {"name", "departmentId"} if with_department else {"name"}
    _reject_unknown(data, allowed, errors)
    name = _text(data, "name", errors)
    department_id = _text(data, "departmentId", errors) if with_department else None
    errors.raise_if_any()
    return {"name": name, "departmentId": department_id}


def validate_employee_input(data: dict, *, creating: bool) -> dict:
    """Shape/range checks only; references and uniqueness are checked by the service."""
    if not isinstance(data, dict):
        raise ValidationError({"": ["Expected an object."]})
    errors = Errors()
    _reject_unknown(data, EMPLOYEE_FIELDS | ({"tempPassword"} if creating else set()), errors)

    out: dict = {}
    out["id"] = _text(data, "id", errors, max_length=7)
    if out["id"] and not ID_RE.match(out["id"]):
        errors.add("id", "Use the form IA-1024.")
    out["fullName"] = _text(data, "fullName", errors)
    out["username"] = _text(data, "username", errors)
    if out["username"] and not USERNAME_RE.match(out["username"]):
        errors.add("username", "Use lowercase letters, digits and dots only.")
    out["departmentId"] = _text(data, "departmentId", errors, max_length=200)
    out["roleId"] = _text(data, "roleId", errors, max_length=200)

    joining = data.get("joiningDate")
    try:
        out["joiningDate"] = dt.date.fromisoformat(joining) if isinstance(joining, str) else None
    except ValueError:
        out["joiningDate"] = None
    if out["joiningDate"] is None or len(joining) != 10:
        errors.add("joiningDate", "Use a real date (YYYY-MM-DD).")

    salary = None
    if data.get("baseSalary") not in (None, ""):
        salary = _number(data, "baseSalary", errors, low=0, high=10_000_000, integer=True)
    try:
        out["baseSalary"] = Decimal(str(salary)) if salary is not None else None
    except InvalidOperation:
        errors.add("baseSalary", "Must be a number.")
    out["fingerprintId"] = _text(data, "fingerprintId", errors, required=False, max_length=50)
    reports_to = data.get("reportsTo", "")
    if not isinstance(reports_to, str):
        errors.add("reportsTo", "Must be text.")
        reports_to = ""
    out["reportsTo"] = reports_to.strip()
    if out["reportsTo"] and out["reportsTo"] == out["id"]:
        errors.add("reportsTo", "An employee cannot report to themselves.")

    out["workingHours"] = _number(data, "workingHours", errors, low=1, high=24)
    out["officeStart"] = _time(data, "officeStart", errors)
    out["officeEnd"] = _time(data, "officeEnd", errors)
    out["graceMinutes"] = _number(data, "graceMinutes", errors, low=0, high=60, integer=True)
    start, end, hours = out["officeStart"], out["officeEnd"], out["workingHours"]
    if start and end:
        span = (end.hour * 60 + end.minute) - (start.hour * 60 + start.minute)
        if span <= 0 or (hours is not None and hours * 60 > span):
            errors.add("officeEnd", "End must be after start and cover the working hours.")

    weekly = data.get("weeklyOff")
    if not isinstance(weekly, list) or not all(
        isinstance(d, str) and d in WEEKDAYS for d in weekly
    ):
        errors.add("weeklyOff", "Pick weekdays from sun to sat.")
        out["weeklyOff"] = []
    else:
        out["weeklyOff"] = [d for d in WEEKDAYS if d in set(weekly)]  # dedupe, week order
        if not 1 <= len(out["weeklyOff"]) <= 6:
            errors.add("weeklyOff", "Pick between 1 and 6 days off.")

    status = data.get("status")
    if status not in ("active", "on_leave"):
        errors.add("status", "Must be active or on_leave.")
    out["status"] = status

    out["tempPassword"] = None
    if creating and "tempPassword" in data:
        temp = data["tempPassword"]
        if not isinstance(temp, str) or password_problems(temp):
            errors.add(
                "tempPassword", "Use 8+ characters with an uppercase letter, number and symbol."
            )
        else:
            out["tempPassword"] = temp

    errors.raise_if_any()
    return out
