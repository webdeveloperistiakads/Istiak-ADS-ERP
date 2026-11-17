"""Union and clip attendance, breaks, meetings and approved overtime once per day."""

import datetime as dt

from django.db.models import Q
from django.utils import timezone

from attendance.dto import break_dto, meeting_dto
from attendance.leave import approved_leave, scheduled
from attendance.models import AttendanceRecord, BreakEntry, Meeting, OvertimeEntry
from attendance.policy import business_tz

TOTAL_FIELDS = {
    "gross_seconds": "grossSeconds",
    "break_seconds": "breakSeconds",
    "working_seconds": "workingSeconds",
    "meeting_seconds": "meetingSeconds",
    "approved_overtime_seconds": "approvedOvertimeSeconds",
}


def instant(day, time):
    return dt.datetime.combine(day, time, tzinfo=business_tz())


def clip(parts, window):
    return [
        (max(a, window[0]), min(b, window[1]))
        for a, b in parts
        if min(b, window[1]) > max(a, window[0])
    ]


def union_seconds(parts):
    total, end = 0, None
    for first, last in sorted(parts):
        start = max(first, end) if end else first
        total += max(0, int((last - start).total_seconds()))
        end = max(end, last) if end else last
    return total


def attendance_window(employee, day, now):
    row = AttendanceRecord.objects.filter(employee=employee, work_date=day).first()
    if (
        not row
        or not scheduled(employee, day)
        or row.status in ("leave", "weekly_off")
        or not row.check_in_at
        or approved_leave([employee.pk], day, day).exists()
    ):
        return None
    end = row.check_out_at
    if end is None and day == now.astimezone(business_tz()).date():
        end = now
    if end is None or end <= row.check_in_at:
        return None
    return row.check_in_at, end


def time_snapshot(employee, day, now=None):
    now = now or timezone.now()
    start = instant(day, dt.time())
    end = start + dt.timedelta(days=1)
    meetings = list(
        Meeting.objects.filter(employee=employee, work_date=day)
        .select_related("employee")
        .order_by("start_at", "public_id")
    )
    breaks = list(
        BreakEntry.objects.filter(employee=employee, started_at__lt=end)
        .filter(Q(ended_at__gt=start) | Q(ended_at__isnull=True))
        .select_related("employee", "ended_by")
        .order_by("started_at", "public_id")
    )
    body = {key: 0 for key in TOTAL_FIELDS.values()}
    body.update(meetings=[meeting_dto(m) for m in meetings], breaks=[break_dto(b) for b in breaks])
    window = attendance_window(employee, day, now)
    if window is None:
        return body
    windows = clip([window], (start, end))
    if not windows:
        return body
    window = windows[0]
    break_parts = clip(
        [(b.started_at, b.ended_at or max(b.started_at, now)) for b in breaks], window
    )
    meeting_parts = clip([(m.start_at, m.end_at) for m in meetings], window)
    overtime_parts = clip(
        [
            (instant(day, o.office_end), instant(day, o.check_out))
            for o in OvertimeEntry.objects.filter(
                employee=employee, work_date=day, status="approved"
            )
        ],
        window,
    )
    gross, rest = union_seconds([window]), union_seconds(break_parts)
    working = max(0, gross - rest)
    body.update(
        grossSeconds=gross,
        breakSeconds=rest,
        workingSeconds=working,
        meetingSeconds=min(
            working,
            max(
                0,
                union_seconds(meeting_parts)
                - union_seconds(
                    [part for meeting in meeting_parts for part in clip(break_parts, meeting)]
                ),
            ),
        ),
        approvedOvertimeSeconds=min(
            10800,
            working,
            max(
                0,
                union_seconds(overtime_parts)
                - union_seconds(
                    [part for overtime in overtime_parts for part in clip(break_parts, overtime)]
                ),
            ),
        ),
    )
    return body
