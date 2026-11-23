"""Calculation of due timestamps and working-time durations (Section 6.5)."""

import datetime as dt

from attendance.leave import approved_leave
from attendance.policy import business_tz
from people.models import WEEKDAYS, Employee


def is_working_day(employee: Employee, day: dt.date) -> bool:
    """True if day is not a weekly off day and has no approved leave for this employee."""
    weekday_code = WEEKDAYS[(day.weekday() + 1) % 7]
    if weekday_code in (employee.weekly_off or []):
        return False
    if approved_leave([employee.pk], day, day).exists():
        return False
    return True


def next_office_start(employee: Employee, from_date: dt.date) -> dt.datetime:
    """Finds the next working day on or after from_date at office_start."""
    day = from_date
    tz = business_tz()
    while not is_working_day(employee, day):
        day += dt.timedelta(days=1)
    return dt.datetime.combine(day, employee.office_start, tzinfo=tz)


def compute_due_at(
    employee: Employee, start_time: dt.datetime, estimated_minutes: int
) -> dt.datetime:
    """Walk forward from start_time counting ONLY that employee's working minutes:

    between their office start and end time, skipping weekly off days and approved leave days.
    If Start Working is clicked outside office hours, counting begins at the next office start.
    Return the timestamp when estimated_minutes of working time have passed.
    """
    if estimated_minutes <= 0:
        estimated_minutes = 30

    tz = business_tz()
    start_dt = start_time.astimezone(tz)
    current_date = start_dt.date()
    current_time = start_dt.time().replace(second=0, microsecond=0)

    # Determine starting cursor
    if not is_working_day(employee, current_date):
        current_dt = next_office_start(employee, current_date + dt.timedelta(days=1))
    elif current_time < employee.office_start:
        current_dt = dt.datetime.combine(current_date, employee.office_start, tzinfo=tz)
    elif current_time >= employee.office_end:
        current_dt = next_office_start(employee, current_date + dt.timedelta(days=1))
    else:
        current_dt = dt.datetime.combine(current_date, current_time, tzinfo=tz)

    remaining_minutes = estimated_minutes
    # Safety limit to prevent infinite loops (e.g. up to 180 days)
    max_days = 180
    days_checked = 0

    while remaining_minutes > 0 and days_checked < max_days:
        if not is_working_day(employee, current_dt.date()):
            current_dt = next_office_start(employee, current_dt.date() + dt.timedelta(days=1))
            days_checked += 1
            continue

        day_end = dt.datetime.combine(current_dt.date(), employee.office_end, tzinfo=tz)
        available_minutes = int((day_end - current_dt).total_seconds() // 60)

        if available_minutes <= 0:
            current_dt = next_office_start(employee, current_dt.date() + dt.timedelta(days=1))
            days_checked += 1
            continue

        if remaining_minutes <= available_minutes:
            current_dt = current_dt + dt.timedelta(minutes=remaining_minutes)
            remaining_minutes = 0
            break
        else:
            remaining_minutes -= available_minutes
            current_dt = next_office_start(employee, current_dt.date() + dt.timedelta(days=1))
            days_checked += 1

    return current_dt


def format_duration(estimated_minutes: int, daily_hours: float = 8.0) -> str:
    """Display format: under one working day -> 'Xh' or 'Xh Ym'; otherwise 'N day(s) Xh'."""
    if estimated_minutes <= 0:
        return "0m"

    daily_minutes = int(daily_hours * 60)
    if daily_minutes <= 0:
        daily_minutes = 480

    if estimated_minutes < daily_minutes:
        hours = estimated_minutes // 60
        mins = estimated_minutes % 60
        if hours > 0 and mins > 0:
            return f"{hours}h {mins}m"
        if hours > 0:
            return f"{hours}h"
        return f"{mins}m"

    days = estimated_minutes // daily_minutes
    rem_minutes = estimated_minutes % daily_minutes
    rem_hours = rem_minutes // 60
    rem_m = rem_minutes % 60

    day_str = f"{days} day{'s' if days > 1 else ''}"
    if rem_hours > 0 and rem_m > 0:
        return f"{day_str} {rem_hours}h {rem_m}m"
    if rem_hours > 0:
        return f"{day_str} {rem_hours}h"
    if rem_m > 0:
        return f"{day_str} {rem_m}m"
    return day_str
