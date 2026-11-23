"""Meeting Zone; edits share month/employee locks with daily submission."""

import hashlib
import json
import uuid

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from attendance.models import Meeting
from core.access import get_scoped_or_404
from core.audit import record_audit
from core.errors import ContractError
from core.models import Company
from payroll.services import lock_months
from people.models import Employee
from reports.models import DailyReport
from reports.serializers import StrictSerializer
from reports.time import attendance_window, instant


class MeetingInput(StrictSerializer):
    id = serializers.CharField(required=False, max_length=200)
    date = serializers.DateField(input_formats=["%Y-%m-%d"])
    title = serializers.CharField(max_length=200, trim_whitespace=True)
    startTime = serializers.TimeField(input_formats=["%H:%M"])
    endTime = serializers.TimeField(input_formats=["%H:%M"])
    note = serializers.CharField(required=False, default="", allow_blank=True, max_length=1000)


class DateRange(serializers.Serializer):
    from_date = serializers.DateField(input_formats=["%Y-%m-%d"])
    to = serializers.DateField(input_formats=["%Y-%m-%d"])

    def validate(self, values):
        if values["to"] < values["from_date"]:
            raise serializers.ValidationError({"to": ["End must be on or after start."]})
        return values


@transaction.atomic
def save_meeting(request, employee, values, meeting_id=None):
    Company.objects.select_for_update().get(pk=employee.company_id)
    meeting_id = meeting_id or values.get("id")
    existing = (
        get_scoped_or_404(Meeting, public_id=meeting_id, employee=employee) if meeting_id else None
    )
    key = request.headers.get("Idempotency-Key", "").strip()
    if len(key) > 100:
        raise serializers.ValidationError({"Idempotency-Key": ["Use at most 100 characters."]})
    fingerprint = hashlib.sha256(
        json.dumps(values, default=str, sort_keys=True).encode()
    ).hexdigest()
    if not existing and key:
        previous = Meeting.objects.filter(employee=employee, idempotency_key=key).first()
        if previous:
            if previous.request_fingerprint != fingerprint:
                raise ContractError(
                    409, "conflict", message="This key was used for another request."
                )
            return previous
    day = values["date"]
    old_day = existing.work_date if existing else day
    for affected in sorted({day, old_day}):
        lock_months(affected, affected)
    Employee.objects.select_for_update().get(pk=employee.pk)
    if DailyReport.objects.filter(
        employee=employee, report_date__in=[day, old_day], status="submitted"
    ).exists():
        raise ContractError(
            409, "conflict", message="A submitted report locks meetings on this date."
        )
    if existing:
        existing = Meeting.objects.select_for_update().get(pk=existing.pk)
    now = timezone.now()
    start, end = instant(day, values["startTime"]), instant(day, values["endTime"])
    window = attendance_window(employee, day, now)
    if (
        day < employee.joining_date
        or end <= start
        or end > now
        or window is None
        or start < window[0]
        or end > window[1]
    ):
        raise serializers.ValidationError(
            {"date": ["Log a past meeting wholly inside recorded attendance, after joining."]}
        )
    row = existing or Meeting(
        company_id=employee.company_id,
        employee=employee,
        public_id=f"meeting-{uuid.uuid4().hex[:12]}",
    )
    row.work_date, row.start_at, row.end_at = day, start, end
    row.title, row.note = values["title"], values["note"]
    if existing:
        row.version += 1
    else:
        row.idempotency_key, row.request_fingerprint = key, fingerprint
    row.save()
    record_audit(
        request,
        action="meeting.updated" if existing else "meeting.created",
        subject_type="meeting",
        subject_public_id=row.public_id,
    )
    from notifications.services import notify

    notify(
        company_id=employee.company_id,
        event_key=f"meeting-logged-congrats:{row.public_id}:{row.version}",
        title="🎉 Meeting Logged!",
        body=f"Great work wrapping up and logging '{row.title}'.",
        audience="employee",
        users=[employee.user],
        related=("meeting", row.public_id),
    )
    return row
