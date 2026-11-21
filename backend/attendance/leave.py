"""Paid leave (B4b): apply, decide, and the PL overlay used by calendars and the late rule.

Rules (docs/backend/api-contract.md "Leave/calendar"): real inclusive dates, to >= from, at most 365
days, reason 1-1000, PL only; at least one scheduled day; no overlap with a pending/approved
range (409); no check-in on an affected scheduled day (422). Rejected ranges can be reapplied.
Finalized-month checks arrive with payroll (B7).
"""

import datetime as dt
import uuid

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from attendance.models import AttendanceRecord, LeaveDecision, LeaveRequest
from core.audit import record_audit
from core.errors import ContractError
from notifications.services import notify
from people.models import WEEKDAYS, Employee

MAX_DAYS = 365


def iso_utc(instant) -> str:
    return instant.astimezone(dt.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def leave_dto(leave: LeaveRequest) -> dict:
    body = {
        "id": leave.public_id,
        "employeeId": leave.employee.employee_code,
        "from": leave.from_date.isoformat(),
        "to": leave.to_date.isoformat(),
        "reason": leave.reason,
        "type": "paid",
        "status": leave.status,
        "requestedAt": iso_utc(leave.requested_at),
    }
    if leave.decided_by_id:
        body["decidedBy"] = leave.decided_by.username
    if leave.decided_at:
        body["decidedAt"] = iso_utc(leave.decided_at)
    if leave.decision_reason:
        body["decisionReason"] = leave.decision_reason
    return body


def dates(first: dt.date, last: dt.date):
    for n in range((last - first).days + 1):
        yield first + dt.timedelta(days=n)


def scheduled(employee: Employee, day: dt.date) -> bool:
    return (
        day >= employee.joining_date
        and WEEKDAYS[(day.weekday() + 1) % 7] not in employee.weekly_off
    )


def approved_leave(employee_ids, first: dt.date, last: dt.date):
    """Approved leave touching [first, last]. Employee pks are global: no tenant context needed."""
    return (
        LeaveRequest.all_companies.filter(
            employee_id__in=list(employee_ids),
            status="approved",
            from_date__lte=last,
            to_date__gte=first,
        )
        .select_related("employee", "decided_by")
        .order_by("from_date", "public_id")
    )


def leave_by_day(leaves) -> dict:
    """(employee pk, date) -> leave public id, for every day an approved request covers."""
    covered = {}
    for leave in leaves:
        for day in dates(leave.from_date, leave.to_date):
            covered[(leave.employee_id, day)] = leave.public_id
    return covered


def _punched_scheduled_days(employee, first, last) -> list[dt.date]:
    rows = AttendanceRecord.objects.filter(
        employee=employee, work_date__range=(first, last), check_in_at__isnull=False
    )
    return [r.work_date for r in rows if scheduled(employee, r.work_date)]


def validate_input(data) -> dict:
    data = data if isinstance(data, dict) else {}
    errors: dict[str, list[str]] = {}
    for key in sorted(set(data) - {"from", "to", "reason"}):
        errors[key] = ["This field is not allowed."]
    parsed = {}
    for key in ("from", "to"):
        value = data.get(key)
        try:
            if not isinstance(value, str) or len(value) != 10:
                raise ValueError
            parsed[key] = dt.date.fromisoformat(value)
        except ValueError:
            errors[key] = ["Use a real date (YYYY-MM-DD)."]
    reason = data.get("reason")
    reason = reason.strip() if isinstance(reason, str) else ""
    if not 1 <= len(reason) <= 1000:
        errors["reason"] = ["Give a reason (1-1000 characters)."]
    if "from" in parsed and "to" in parsed:
        if parsed["to"] < parsed["from"]:
            errors["to"] = ["The end date must be on or after the start date."]
        elif (parsed["to"] - parsed["from"]).days + 1 > MAX_DAYS:
            errors["to"] = [f"Request at most {MAX_DAYS} days at a time."]
    if errors:
        raise ValidationError(errors)
    return {"from": parsed["from"], "to": parsed["to"], "reason": reason}


def apply(request, employee: Employee, values: dict) -> LeaveRequest:
    first, last = values["from"], values["to"]
    if not any(scheduled(employee, day) for day in dates(first, last)):
        raise ValidationError({"from": ["The range has no scheduled work days."]})
    with transaction.atomic():
        from payroll.services import lock_months

        lock_months(first, last)
        Employee.objects.select_for_update().get(pk=employee.pk)  # serialize this employee
        overlap = LeaveRequest.objects.filter(
            employee=employee,
            status__in=["pending", "approved"],
            from_date__lte=last,
            to_date__gte=first,
        )
        if overlap.exists():
            raise ContractError(
                409, "conflict", message="These dates overlap another leave request."
            )
        if _punched_scheduled_days(employee, first, last):
            raise ValidationError({"from": ["You already checked in on a day in this range."]})
        leave = LeaveRequest.objects.create(
            public_id=f"leave-{uuid.uuid4().hex[:12]}",
            employee=employee,
            from_date=first,
            to_date=last,
            reason=values["reason"],
            requested_at=timezone.now(),
        )
        record_audit(
            request,
            action="leave.requested",
            subject_type="leave",
            subject_public_id=leave.public_id,
        )
    return leave


def validate_decision(data) -> dict:
    data = data if isinstance(data, dict) else {}
    errors: dict[str, list[str]] = {}
    for key in sorted(set(data) - {"status", "reason"}):
        errors[key] = ["This field is not allowed."]
    status = data.get("status")
    if status not in ("approved", "rejected"):
        errors["status"] = ["Must be approved or rejected."]
    reason = data.get("reason", "")
    reason = reason.strip() if isinstance(reason, str) else None
    if reason is None or len(reason) > 1000:
        errors["reason"] = ["Use at most 1000 characters."]
    elif status == "rejected" and not reason:
        errors["reason"] = ["Give a reason when rejecting."]
    if errors:
        raise ValidationError(errors)
    return {"status": status, "reason": reason}


def decide(request, leave: LeaveRequest, values: dict) -> LeaveRequest:
    """Pending -> approved/rejected once. An identical retry returns the same result."""
    status, reason = values["status"], values["reason"]
    with transaction.atomic():
        from payroll.services import lock_months

        months = lock_months(leave.from_date, leave.to_date, allow_finalized=True)
        Employee.objects.select_for_update().get(pk=leave.employee_id)
        leave = LeaveRequest.objects.select_for_update().get(pk=leave.pk)
        if leave.status != "pending":
            if leave.status == status and leave.decision_reason == reason:
                return leave
            raise ContractError(409, "conflict", message="This leave request was already decided.")
        if any(month.status == "finalized" for month in months):
            raise ContractError(409, "conflict", message="This payroll month is finalized.")
        if status == "approved" and _punched_scheduled_days(
            leave.employee, leave.from_date, leave.to_date
        ):
            raise ValidationError({"status": ["The employee checked in on a day in this range."]})
        now = timezone.now()
        leave.status, leave.decided_by, leave.decided_at = status, request.user, now
        leave.decision_reason = reason
        leave.save()
        LeaveDecision.objects.create(
            leave_request=leave,
            status=status,
            reason=reason,
            decided_by=request.user,
            decided_at=now,
        )
        word = "approved" if status == "approved" else "rejected"
        notify(
            company_id=leave.company_id,
            event_key=f"leave:{leave.public_id}:{status}",
            title=f"Leave {word}",
            body=f"Your paid leave {leave.from_date:%d %b} - {leave.to_date:%d %b} was {word}.",
            audience="employee",
            users=[leave.employee.user],
            related=("leave", leave.public_id),
        )
        record_audit(
            request,
            action=f"leave.{status}",
            subject_type="leave",
            subject_public_id=leave.public_id,
            metadata={"reason": reason},
        )
    return leave
