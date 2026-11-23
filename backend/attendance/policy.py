"""Server-owned attendance rules, ported from frontend/src/lib/payroll.ts and lib/logic/work.ts.

- Late: check-in strictly after office start + grace (equal is on time). One late per date.
- Late cut: floor(lates / latesPerDeduction) days per month; the remainder resets each month.
  PL and weekly-off days never count.
- Overtime points: accumulated full hours per employee/day, at most 3.
"""

import calendar
import datetime as dt
from dataclasses import dataclass
from zoneinfo import ZoneInfo

from django.conf import settings

from core.models import CompanySettings

DEFAULT_GRACE_MINUTES = 10
DEFAULT_LATES_PER_DEDUCTION = 3
MAX_OVERTIME_POINTS = 3


def business_tz() -> ZoneInfo:
    return ZoneInfo(settings.BUSINESS_TIME_ZONE)


def local_time(instant: dt.datetime | None) -> dt.time | None:
    return (
        instant.astimezone(business_tz()).time().replace(second=0, microsecond=0)
        if instant
        else None
    )


def business_today() -> dt.date:
    return dt.datetime.now(business_tz()).date()


@dataclass(frozen=True)
class LatePolicy:
    grace_minutes: int = DEFAULT_GRACE_MINUTES
    lates_per_deduction: int = DEFAULT_LATES_PER_DEDUCTION


def policy_for(company_id) -> LatePolicy:
    row = CompanySettings.all_companies.filter(company_id=company_id).first()
    if row is None:
        return LatePolicy()
    return LatePolicy(row.grace_minutes, row.lates_per_deduction)


def minutes_of(value: dt.time) -> int:
    return value.hour * 60 + value.minute


def is_late(check_in: dt.time, office_start: dt.time, grace_minutes: int) -> bool:
    return minutes_of(check_in) - minutes_of(office_start) > grace_minutes


def effective_status(record, employee, policy: LatePolicy) -> str:
    """Stored absent/leave/weekly_off stay; punched days are on_time/late by the current policy."""
    check_in = local_time(record.check_in_at)
    if record.status in ("absent", "leave", "weekly_off") or check_in is None:
        return record.status
    return "late" if is_late(check_in, employee.office_start, policy.grace_minutes) else "on_time"


@dataclass(frozen=True)
class LateSummary:
    late_days: int
    deduction_days: int
    toward_next_cut: int


def late_summary(late_days: int, policy: LatePolicy) -> LateSummary:
    """Every `lates_per_deduction` lates in a month cut one day; leftovers do not carry over."""
    per = policy.lates_per_deduction
    return LateSummary(late_days, late_days // per, late_days % per)


def monthly_late_summary(employee, month: str, policy: LatePolicy | None = None) -> LateSummary:
    """Count one late per date in `month` (YYYY-MM) for this employee only."""
    from attendance.models import AttendanceRecord

    policy = policy or policy_for(employee.company_id)
    year, mon = (int(part) for part in month.split("-"))
    records = AttendanceRecord.all_companies.filter(
        company_id=employee.company_id,
        employee=employee,
        work_date__year=year,
        work_date__month=mon,
    )
    from attendance.leave import approved_leave, leave_by_day

    first = dt.date(year, mon, 1)
    last = dt.date(year, mon, calendar.monthrange(year, mon)[1])
    covered = leave_by_day(approved_leave([employee.pk], first, last))
    late_days = sum(
        1
        for r in records
        if (employee.pk, r.work_date) not in covered
        and effective_status(r, employee, policy) == "late"
    )
    return late_summary(late_days, policy)


def overtime_minutes(office_end: dt.time, check_out: dt.time) -> int:
    return max(0, minutes_of(check_out) - minutes_of(office_end))


def overtime_points(minutes: int, already_approved_minutes: int = 0) -> int:
    """Full hours accumulate per employee/day; the day's total is capped at 3 points."""
    total = min(MAX_OVERTIME_POINTS, (already_approved_minutes + max(0, minutes)) // 60)
    before = min(MAX_OVERTIME_POINTS, already_approved_minutes // 60)
    return max(0, total - before)
