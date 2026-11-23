"""Lunch Zone: one server-timed break per employee; admins may end one with a reason."""

import datetime as dt
import uuid

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers

from attendance.leave import approved_leave
from attendance.models import AttendanceRecord, BreakEntry, Meeting
from attendance.policy import business_today
from core.audit import record_audit
from core.errors import ContractError
from notifications.services import notify
from people.models import Employee
from reports.serializers import StrictSerializer


class EndInput(StrictSerializer):
    reason = serializers.CharField(max_length=500, trim_whitespace=True)


def seconds(row, now=None):
    """Time taken: whole seconds from start to end (or to now while it runs)."""
    end = row.ended_at or now or timezone.now()
    return max(0, int((end - row.started_at).total_seconds()))


@transaction.atomic
def start_break(request, employee):
    key = request.headers.get("Idempotency-Key", "").strip()
    if len(key) > 100:
        raise serializers.ValidationError({"Idempotency-Key": ["Use at most 100 characters."]})
    Employee.objects.select_for_update().get(pk=employee.pk)
    if key:
        replay = BreakEntry.objects.filter(employee=employee, idempotency_key=key).first()
        if replay:
            return replay  # the same start, even after it stopped
    if BreakEntry.objects.filter(employee=employee, ended_at__isnull=True).exists():
        raise ContractError(409, "conflict", message="A break is already running.")
    now, today = timezone.now(), business_today()
    record = AttendanceRecord.objects.filter(employee=employee, work_date=today).first()
    if (
        not record
        or not record.check_in_at
        or record.check_out_at
        or approved_leave([employee.pk], today, today).exists()
    ):
        raise serializers.ValidationError({"body": ["Check in today before starting a break."]})
    if Meeting.objects.filter(employee=employee, start_at__lte=now, end_at__gt=now).exists():
        raise serializers.ValidationError({"body": ["You are in a recorded meeting."]})
    try:
        with transaction.atomic():
            row = BreakEntry.objects.create(
                company_id=employee.company_id,
                employee=employee,
                public_id=f"break-{uuid.uuid4().hex[:12]}",
                started_at=now,
                idempotency_key=key,
            )
    except IntegrityError as exc:  # a competing start won the one-active constraint
        raise ContractError(409, "conflict", message="A break is already running.") from exc
    record_audit(
        request, action="break.started", subject_type="break", subject_public_id=row.public_id
    )
    return row


@transaction.atomic
def end_break(request, row, *, admin=None, reason=""):
    row = BreakEntry.objects.select_for_update().select_related("employee").get(pk=row.pk)
    if row.ended_at:
        return row  # repeat returns the original end
    row.ended_at, row.version = timezone.now(), row.version + 1
    row.ended_by, row.end_reason = admin, reason
    row.save()
    record_audit(
        request,
        action="break.ended_by_admin" if admin else "break.stopped",
        subject_type="break",
        subject_public_id=row.public_id,
    )
    return row


def remind_long_breaks(now=None):
    """Once per break: a "still on break" notice after one hour. No auto-stop."""
    now = now or timezone.now()
    due = BreakEntry.objects.filter(
        ended_at__isnull=True,
        reminded_at__isnull=True,
        started_at__lte=now - dt.timedelta(hours=1),
    ).select_related("employee__user")
    sent = 0
    for row in due.order_by("started_at", "pk"):
        with transaction.atomic():
            claimed = BreakEntry.objects.filter(pk=row.pk, reminded_at__isnull=True).update(
                reminded_at=now
            )
            if not claimed:
                continue  # another run got it first
            notify(
                company_id=row.company_id,
                event_key=f"break-reminder:{row.public_id}",
                title="Still on break",
                body="You have been on a break for over 1 hour. Stop it when you are back.",
                audience="employee",
                users=[row.employee.user],
                related=("break", row.public_id),
            )
            sent += 1
    return sent
