"""Frontend productivity v1 port. Numerical evidence only; never calls a model."""

import datetime as dt
import math

from django.db.models import Min

from attendance.leave import approved_leave, dates, scheduled
from attendance.models import AttendanceRecord
from attendance.policy import business_today
from people.models import Employee
from reports.models import DailyReport
from reports.periods import period_range
from reports.time import TOTAL_FIELDS, time_snapshot
from tasks.models import Task


def rounded(value):
    return math.floor(value + 0.5)  # JavaScript Math.round for nonnegative scores


def unit(value):
    return min(1, nonnegative(value))


def nonnegative(value):
    return max(0, value) if math.isfinite(value) else 0


def score_day(row):
    s, w, b = (nonnegative(row[k]) for k in ("scheduledSeconds", "workingSeconds", "breakSeconds"))
    m = min(nonnegative(row["meetingSeconds"]), w)
    o = min(nonnegative(row["approvedOvertimeSeconds"]), 10800, w)
    quality = (
        (0.5 + 0.3 * unit(row["doneCount"] / 5) + 0.2 * unit(row["upcomingCount"] / 3))
        if row["reportSubmitted"]
        else 0
    )
    components = {
        "reportQuality": unit(quality),
        "workCoverage": unit(max(w - o, 0) / s) if s > 0 else 0,
        "breakEfficiency": unit(w / (w + b)) if w + b > 0 else 0,
        "overtimeContribution": unit(o / 10800),
        "meetingBalance": 0.5 if m == 0 else unit(m / 1800) * unit(0.4 * w / m),
    }
    evidence = row["reportSubmitted"] or w > 0 or b > 0 or m > 0
    value = rounded(
        sum(
            weight * components[key]
            for key, weight in zip(components, (40, 30, 15, 10, 5), strict=True)
        )
    )
    return (None if s <= 0 else min(100, max(0, value)) if evidence else 0), components


def score_period(employee_id, first, last, inputs):
    eligible = [
        r for r in inputs if math.isfinite(r["scheduledSeconds"]) and r["scheduledSeconds"] > 0
    ]
    scores = [score_day(r) for r in eligible]
    components = {}
    for _, parts in scores:
        for key, value in parts.items():
            components[key] = components.get(key, 0) + value / len(eligible)
    return {
        "employeeId": employee_id,
        "from": first.isoformat(),
        "to": last.isoformat(),
        "inputs": eligible,
        "formulaVersion": "v1",
        "provisional": False,
        "eligibleDays": len(eligible),
        "components": components,
        "score": rounded(sum(s[0] for s in scores) / len(scores)) if scores else None,
        "coverage": sum(r["reportSubmitted"] for r in eligible) / len(eligible) if eligible else 0,
    }


def productivity_range(period, today=None):
    today = today or business_today()
    if period != "all":
        return period_range(period, today)[0], today - dt.timedelta(days=1)
    firsts = [
        AttendanceRecord.objects.aggregate(v=Min("work_date"))["v"],
        DailyReport.objects.aggregate(v=Min("report_date"))["v"],
    ]
    return min((d for d in firsts if d is not None), default=today), today - dt.timedelta(days=1)


def item_counts(report, tasks):
    if not report:
        return 0, 0
    normalize = lambda text: " ".join(text.strip().lower().split())  # noqa: E731
    completed = [t for t in tasks if t.status == "done" and t.completed_date == report.report_date]
    ids = {t.pk for t in completed}
    texts = {
        normalize(text) for t in completed for text in (t.title, f"{t.title} \u2014 {t.client}")
    }
    items = list(report.items.all())
    done = {
        normalize(i.text)
        for i in items
        if i.list_kind == "done"
        and i.task_id not in ids
        and normalize(i.text)
        and normalize(i.text) not in texts
    }
    upcoming = [i for i in items if i.list_kind == "upcoming" and i.text.strip()]
    refs = {i.task_id for i in upcoming if i.task_id}
    ref_text = {normalize(i.text) for i in upcoming if i.task_id}
    free = {normalize(i.text) for i in upcoming if not i.task_id} - ref_text
    return len(ids) + len(done), len(refs) + len(free)


def inputs_for(employee, first, last):
    reports = {
        r.report_date: r
        for r in DailyReport.objects.filter(
            employee=employee, status="submitted", report_date__range=(first, last)
        )
        .select_related("time_snapshot")
        .prefetch_related("items")
    }
    attendance = {
        r.work_date: r
        for r in AttendanceRecord.objects.filter(employee=employee, work_date__range=(first, last))
    }
    off = set()
    for leave in approved_leave([employee.pk], first, last):
        off.update(dates(max(first, leave.from_date), min(last, leave.to_date)))
    tasks = list(Task.objects.filter(employee=employee, deleted_at__isnull=True))
    inputs = []
    for day in dates(max(first, employee.joining_date), last):
        record, report = attendance.get(day), reports.get(day)
        if (
            not scheduled(employee, day)
            or day in off
            or (record and record.status in ("leave", "weekly_off"))
        ):
            continue
        if report:
            time = {
                key: getattr(report.time_snapshot, field) for field, key in TOTAL_FIELDS.items()
            }
        elif record and record.check_in_at:
            time = time_snapshot(employee, day)
        else:
            time = {key: 0 for key in TOTAL_FIELDS.values()}
        done, upcoming = item_counts(report, tasks)
        inputs.append(
            {
                "date": day.isoformat(),
                "scheduledSeconds": report.scheduled_seconds
                if report and report.scheduled_seconds is not None
                else employee.working_hours * 3600,
                **{
                    key: time[key]
                    for key in (
                        "workingSeconds",
                        "breakSeconds",
                        "meetingSeconds",
                        "approvedOvertimeSeconds",
                    )
                },
                "doneCount": report.done_count
                if report and report.done_count is not None
                else done,
                "upcomingCount": report.upcoming_count
                if report and report.upcoming_count is not None
                else upcoming,
                "reportSubmitted": report is not None,
            }
        )
    return inputs


def details(employee, period="monthly", today=None, override=None):
    first, last = override or productivity_range(period, today)
    return score_period(employee.employee_code, first, last, inputs_for(employee, first, last))


def staff():
    return list(Employee.objects.select_related("user", "department").order_by("employee_code"))


def ranks(people, first, last):
    rows = []
    for employee in people:
        result = details(employee, override=(first, last))
        rows.append(
            {
                "employee": {
                    "id": employee.employee_code,
                    "fullName": employee.user.full_name,
                    "departmentId": employee.department.public_id,
                    "avatarTone": employee.user.avatar_tone,
                },
                "score": result["score"],
                "coverage": result["coverage"],
            }
        )
    rows.sort(
        key=lambda r: (
            -(r["score"] if r["score"] is not None else -1),
            r["employee"]["fullName"].casefold(),
            r["employee"]["id"],
        )
    )
    rank = 0
    for index, row in enumerate(rows):
        if index == 0 or row["score"] != rows[index - 1]["score"]:
            rank = index + 1
        row["rank"] = rank if row["score"] is not None else None
    return rows


def leaderboard(period="monthly", today=None):
    first, last = productivity_range(period, today)
    people = staff()
    current = ranks(people, first, last)
    previous = (
        {}
        if period == "all"
        else {
            r["employee"]["id"]: r["rank"]
            for r in ranks(people, *period_range(period, first - dt.timedelta(days=1)))
        }
    )
    for row in current:
        if previous.get(row["employee"]["id"]) is not None:
            row["previousRank"] = previous[row["employee"]["id"]]
    return current


def work_records(today=None):
    today = today or business_today()
    first, last = productivity_range("all", today)
    rows = []
    for employee in staff():
        for row in inputs_for(employee, first, last):
            score, _ = score_day(row)
            if score is not None:
                rows.append(
                    {
                        "employeeId": employee.employee_code,
                        "date": row["date"],
                        "score": score,
                        "previousRank": 0,
                        "insight": "Productivity v1 from recorded work and submitted reports.",
                    }
                )
    # Historical competition ranks from the preceding recorded day; 0 means no prior rank.
    by_day = {}
    for row in rows:
        by_day.setdefault(row["date"], []).append(row)
    previous = {}
    for day in sorted(by_day):
        ordered = sorted(by_day[day], key=lambda r: (-r["score"], r["employeeId"]))
        current, rank = {}, 0
        for index, row in enumerate(ordered):
            if index == 0 or row["score"] != ordered[index - 1]["score"]:
                rank = index + 1
            row["previousRank"] = previous.get(row["employeeId"], 0)
            current[row["employeeId"]] = rank
        previous = current
    return rows
