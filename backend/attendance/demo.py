"""Dev-only attendance/overtime seed mirroring frontend/src/lib/api/mock/data/work.ts and rahim.ts.

1-10 Nov 2026 for the whole roster. Fridays are weekly off; on_leave employees are on leave;
check-ins follow the mock's late pattern. Overtime rows copy the mock's list; the attendance
check-out of each overtime day is set to the overtime check-out so both agree.
"""

import datetime as dt
import uuid

from django.utils import timezone

from attendance.models import AttendanceRecord, OvertimeEntry
from attendance.policy import business_tz, minutes_of, overtime_minutes, overtime_points
from people import demo_data
from people.models import Employee

DAYS = [dt.date(2026, 11, d) for d in range(1, 11)]

RAHIM_DAYS = {
    "2026-11-10": ("on_time", "09:52", None),
    "2026-11-09": ("late", "10:12", "19:05"),
    "2026-11-08": ("leave", None, None),
    "2026-11-07": ("on_time", "09:50", "21:00"),
    "2026-11-06": ("weekly_off", None, None),
    "2026-11-05": ("late", "10:14", "19:02"),
    "2026-11-04": ("on_time", "09:55", "21:30"),
    "2026-11-03": ("late", "10:18", "19:10"),
    "2026-11-02": ("on_time", "09:49", "19:04"),
    "2026-11-01": ("on_time", "09:53", "19:01"),
}

NOV_9_PUNCHES = {
    "IA-1001": ("09:48", "19:42"),
    "IA-1002": ("09:55", "20:30"),
    "IA-1011": ("09:51", "18:34"),
    "IA-1003": ("10:13", "18:20"),
    "IA-1007": ("10:58", "19:34"),
    "IA-1013": ("09:59", "19:01"),
    "IA-1015": ("10:52", "21:15"),
    "IA-1009": (None, None),
    "IA-1016": (None, None),
}

HISTORICAL_LATE = {
    "IA-1002": [2],
    "IA-1011": [2],
    "IA-1013": [3],
    "IA-1019": [0, 2, 4],
    "IA-1016": [4],
}

# (employee, date, office end, check-out, reason, status) as in the mock's otRows.
OVERTIME = [
    ("IA-1002", "2026-11-09", "19:00", "20:30", "Shapla Foods reel — client revisions", "pending"),
    ("IA-1015", "2026-11-09", "20:00", "21:15", "Meghna Textiles landing page deploy", "pending"),
    ("IA-1001", "2026-11-09", "19:00", "19:42", "Festive banners ×6", "pending"),
    ("IA-1019", "2026-11-08", "19:00", "21:05", "Nodi Fashion logo animation", "pending"),
    ("IA-1002", "2026-11-08", "19:00", "21:40", "Shapla Foods reel — rough cut", "approved"),
    ("IA-1024", "2026-11-07", "19:00", "21:00", "Winter campaign launch monitoring", "approved"),
    ("IA-1007", "2026-11-07", "20:00", "22:10", "Padma Travels server migration", "approved"),
    ("IA-1003", "2026-11-07", "19:00", "20:05", "Client call (no linked task)", "rejected"),
    ("IA-1001", "2026-11-07", "19:00", "20:20", "Meghna Textiles key visual", "approved"),
    # Rahim's calendar shows 150 overtime minutes on 4 Nov; give it a matching approved entry.
    ("IA-1024", "2026-11-04", "19:00", "21:30", "Shapla Foods campaign go-live", "approved"),
]


def _instant(day: dt.date, hhmm: str | None):
    if not hhmm:
        return None
    return dt.datetime.combine(day, dt.time.fromisoformat(hhmm), tzinfo=business_tz())


def _plus(value: dt.time, minutes: int) -> str:
    total = minutes_of(value) + minutes
    return f"{total // 60:02d}:{total % 60:02d}"


def _day_plan(employee, index: int, day: dt.date):
    code = employee.employee_code
    if code == "IA-1024":
        return RAHIM_DAYS[day.isoformat()]
    if day.weekday() == 4:  # Friday
        return ("weekly_off", None, None)
    if day == dt.date(2026, 11, 9) and code in NOV_9_PUNCHES:
        check_in, check_out = NOV_9_PUNCHES[code]
        if check_in:
            return ("on_time", check_in, check_out)
        return ("leave" if employee.status == "on_leave" else "absent", None, None)
    if employee.status == "on_leave":
        return ("leave", None, None)
    today = demo_data.TODAY_STATUS.get(code, "on_time")
    if today == "absent":
        return ("absent", None, None)
    late = index in HISTORICAL_LATE.get(code, []) or (today == "late" and index == 9)
    minutes = 14 if index in HISTORICAL_LATE.get(code, []) else 24
    check_in = _plus(employee.office_start, minutes) if late else _plus(employee.office_start, 0)
    check_out = None if index == 9 else employee.office_end.strftime("%H:%M")
    return ("on_time", check_in, check_out)


def seed_attendance(company) -> tuple[int, int]:
    employees = {
        e.employee_code: e for e in Employee.all_companies.filter(company_id=company.company_id)
    }
    OvertimeEntry.all_companies.filter(company_id=company.company_id).delete()
    records = {}
    for code, employee in employees.items():
        for index, day in enumerate(DAYS):
            status, check_in, check_out = _day_plan(employee, index, day)
            records[(code, day)], _ = AttendanceRecord.all_companies.update_or_create(
                company_id=company.company_id,
                employee=employee,
                work_date=day,
                defaults={
                    "status": status,
                    "check_in_at": _instant(day, check_in),
                    "check_out_at": _instant(day, check_out),
                    "source": "seed",
                },
            )

    approved_minutes: dict = {}
    for n, (code, date, office_end, check_out, reason, status) in enumerate(OVERTIME, start=1):
        day = dt.date.fromisoformat(date)
        record = records[(code, day)]
        record.check_out_at = _instant(day, check_out)
        record.save(update_fields=["check_out_at", "updated_at"])
        end, out = dt.time.fromisoformat(office_end), dt.time.fromisoformat(check_out)
        proposed = None
        if status == "approved":
            already = approved_minutes.get((code, day), 0)
            proposed = overtime_points(overtime_minutes(end, out), already)
            approved_minutes[(code, day)] = already + overtime_minutes(end, out)
        OvertimeEntry.all_companies.create(
            company_id=company.company_id,
            public_id=f"OT-{n}" if n <= 9 else f"ot-{uuid.uuid4().hex[:12]}",
            employee=employees[code],
            attendance_record=record,
            work_date=day,
            office_end=end,
            check_out=out,
            reason=reason,
            status=status,
            proposed_points=proposed,
            kpi_status="pending" if status == "approved" else "",
        )
    return len(records), len(OVERTIME)


def seed_today_checkins(company) -> int:
    """Open today's demo attendance after historical reports and snapshots are seeded."""
    now = timezone.now()
    today = now.astimezone(business_tz()).date()
    employees = Employee.all_companies.filter(
        company_id=company.company_id, status="active", user__is_active=True
    )
    count = 0
    for employee in employees:
        office_start = dt.datetime.combine(today, employee.office_start, tzinfo=business_tz())
        AttendanceRecord.all_companies.update_or_create(
            company_id=company.company_id,
            employee=employee,
            work_date=today,
            defaults={
                "status": "on_time",
                "check_in_at": min(office_start, now),
                "check_out_at": None,
                "source": "seed",
            },
        )
        count += 1
    return count


# Leave requests from frontend/src/lib/api/mock/data/phase8.ts (decided by sadia.karim).
LEAVE = [
    (
        "L-0001",
        "IA-1009",
        "2026-11-01",
        "2026-11-14",
        "Family wedding in Sylhet",
        "approved",
        "2026-10-26T05:10:00Z",
        "2026-10-27T04:30:00Z",
        "",
    ),
    (
        "L-0002",
        "IA-1018",
        "2026-11-01",
        "2026-11-12",
        "Recovering from surgery",
        "approved",
        "2026-10-28T06:00:00Z",
        "2026-10-28T09:15:00Z",
        "",
    ),
    (
        "L-0003",
        "IA-1024",
        "2026-11-08",
        "2026-11-08",
        "Cousin's wedding",
        "approved",
        "2026-11-04T07:20:00Z",
        "2026-11-04T10:05:00Z",
        "",
    ),
    (
        "L-0004",
        "IA-1024",
        "2026-10-29",
        "2026-10-30",
        "Trip to Cox's Bazar",
        "rejected",
        "2026-10-20T05:40:00Z",
        "2026-10-21T04:45:00Z",
        "Campaign launch week. Please pick dates after 5 Nov.",
    ),
    (
        "L-0005",
        "IA-1003",
        "2026-11-27",
        "2026-12-01",
        "Visiting parents in Rajshahi",
        "pending",
        "2026-11-09T08:30:00Z",
        None,
        "",
    ),
    (
        "L-0006",
        "IA-1015",
        "2026-11-16",
        "2026-11-17",
        "Passport renewal appointment",
        "pending",
        "2026-11-10T03:50:00Z",
        None,
        "",
    ),
]


def seed_leave(company, decided_by) -> int:
    from attendance.models import LeaveDecision, LeaveRequest

    employees = {
        e.employee_code: e for e in Employee.all_companies.filter(company_id=company.company_id)
    }
    LeaveDecision.all_companies.filter(company_id=company.company_id).delete()
    LeaveRequest.all_companies.filter(company_id=company.company_id).delete()
    for public_id, code, first, last, reason, status, requested, decided, note in LEAVE:
        leave = LeaveRequest.all_companies.create(
            company_id=company.company_id,
            public_id=public_id,
            employee=employees[code],
            from_date=dt.date.fromisoformat(first),
            to_date=dt.date.fromisoformat(last),
            reason=reason,
            status=status,
            requested_at=dt.datetime.fromisoformat(requested),
            decided_by=decided_by if decided else None,
            decided_at=dt.datetime.fromisoformat(decided) if decided else None,
            decision_reason=note,
        )
        if decided:
            LeaveDecision.all_companies.create(
                company_id=company.company_id,
                leave_request=leave,
                status=status,
                reason=note,
                decided_by=decided_by,
                decided_at=leave.decided_at,
            )
    return len(LEAVE)
