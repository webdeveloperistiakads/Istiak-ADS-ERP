"""Read-only tools Istiak AI can call while it works out an answer.

Every tool reads through tenant-scoped managers (the chat view sets the tenant context), never
writes, and is chosen by role: admins get company tools, employees only their own records.
Owner decision (21 Nov 2026): admin tools may return employee names; individual salaries are
never returned, only company and department totals. Leave reasons and complaint text are not
read. Results are capped so a prompt stays small for the local model.
"""

import datetime as dt
import json
from collections import Counter
from decimal import Decimal

from django.db.models import Q

from attendance.leave import approved_leave
from attendance.models import AttendanceRecord, LeaveRequest, Meeting
from attendance.policy import business_today, effective_status, local_time, policy_for
from people.models import Employee
from tasks.models import Task

MAX_RANGE_DAYS = 62
MAX_ROWS = 40
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


class ToolError(Exception):
    """A safe message for the model, e.g. a bad date."""


# --- helpers ---------------------------------------------------------------------------


def _date(value, field: str) -> dt.date:
    if not isinstance(value, str):
        raise ToolError(f"{field} must be a date like 2026-11-20.")
    try:
        return dt.date.fromisoformat(value.strip())
    except ValueError as exc:
        raise ToolError(f"{field} must be a date like 2026-11-20.") from exc


def _range(args: dict, default_days: int = 7) -> tuple[dt.date, dt.date]:
    today = business_today()
    last = _date(args["to_date"], "to_date") if args.get("to_date") else today
    first = (
        _date(args["from_date"], "from_date")
        if args.get("from_date")
        else last - dt.timedelta(days=default_days - 1)
    )
    if first > last:
        raise ToolError("from_date must be on or before to_date.")
    if (last - first).days + 1 > MAX_RANGE_DAYS:
        raise ToolError(f"Use a range of at most {MAX_RANGE_DAYS} days.")
    return first, last


def _hhmm(instant) -> str | None:
    value = local_time(instant)
    return value.strftime("%H:%M") if value else None


def _people(query: str | None = None, active_only: bool = True):
    rows = Employee.objects.select_related("user", "department", "job_role").order_by(
        "employee_code"
    )
    if active_only:
        rows = rows.filter(user__is_active=True)
    if query:
        query = query.strip()
        rows = rows.filter(
            Q(user__full_name__icontains=query)
            | Q(employee_code__iexact=query)
            | Q(department__name__icontains=query)
        )
    return list(rows)


def _person(employee) -> dict:
    return {
        "name": employee.user.full_name,
        "employeeId": employee.employee_code,
        "department": employee.department.name,
    }


def _own_employee(user):
    employee = Employee.objects.select_related("user", "department").filter(user=user).first()
    if employee is None:
        raise ToolError("No employee record is linked to this login.")
    return employee


def _day_statuses(employees, first: dt.date, last: dt.date) -> dict:
    """(employee pk, date) -> status for recorded days, approved leave and weekly offs."""
    if not employees:
        return {}
    by_pk = {e.pk: e for e in employees}
    policy = policy_for(employees[0].company_id)
    result = {}
    for row in AttendanceRecord.objects.filter(
        employee_id__in=list(by_pk), work_date__range=(first, last)
    ):
        result[(row.employee_id, row.work_date)] = (
            effective_status(row, by_pk[row.employee_id], policy),
            row,
        )
    for leave in approved_leave(by_pk, first, last):
        day = max(leave.from_date, first)
        while day <= min(leave.to_date, last):
            result[(leave.employee_id, day)] = ("leave", None)
            day += dt.timedelta(days=1)
    day = first
    while day <= last:
        weekday = WEEKDAYS[day.weekday()]
        for employee in employees:
            if weekday in (employee.weekly_off or []):
                result.setdefault((employee.pk, day), ("weekly_off", None))
        day += dt.timedelta(days=1)
    return result


# --- admin tools -----------------------------------------------------------------------


def attendance_on_date(user, args):
    day = _date(args.get("date"), "date")
    employees = _people(active_only=True)
    statuses = _day_statuses(employees, day, day)
    people, counts = [], Counter()
    for employee in employees:
        status, record = statuses.get((employee.pk, day), ("no_record", None))
        counts[status] += 1
        row = {**_person(employee), "status": status}
        if record is not None:
            row["checkIn"] = _hhmm(record.check_in_at)
            row["checkOut"] = _hhmm(record.check_out_at)
        people.append(row)
    return {
        "date": day.isoformat(),
        "weekday": day.strftime("%A"),
        "counts": dict(counts),
        "note": "no_record means the scanner has no entry for that person on that day.",
        "people": people[:MAX_ROWS],
    }


def attendance_summary(user, args):
    first, last = _range(args)
    employees = _people(args.get("employee"), active_only=True)
    statuses = _day_statuses(employees, first, last)
    rows = []
    for employee in employees[:MAX_ROWS]:
        counts = Counter(
            status
            for (pk, _day), (status, _record) in statuses.items()
            if pk == employee.pk and status != "weekly_off"
        )
        rows.append(
            {
                **_person(employee),
                **{k: counts.get(k, 0) for k in ("on_time", "late", "absent", "leave")},
            }
        )
    return {"from": first.isoformat(), "to": last.isoformat(), "employees": rows}


def leave_requests(user, args):
    first, last = _range(args, default_days=30)
    rows = LeaveRequest.objects.select_related("employee__user", "employee__department").filter(
        from_date__lte=last, to_date__gte=first
    )
    if args.get("status"):
        rows = rows.filter(status=args["status"])
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "requests": [
            {
                **_person(row.employee),
                "fromDate": row.from_date.isoformat(),
                "toDate": row.to_date.isoformat(),
                "days": (row.to_date - row.from_date).days + 1,
                "status": row.status,
            }
            for row in rows.order_by("from_date")[:MAX_ROWS]
        ],
    }


def _task_rows(rows):
    today = business_today()
    return [
        {
            "title": task.title,
            "client": task.client or None,
            "owner": task.employee.user.full_name,
            "status": task.status,
            "priority": task.priority,
            "due": task.due_date.isoformat(),
            "note": task.note[:120] if task.note else None,
            "isDueToday": task.due_date == today,
            "overdue": task.status != "done" and task.due_date < today,
        }
        for task in rows[:MAX_ROWS]
    ]


def tasks_list(user, args):
    rows = Task.objects.select_related("employee__user").filter(deleted_at__isnull=True)
    if args.get("status"):
        rows = rows.filter(status=args["status"])
    if args.get("employee"):
        rows = rows.filter(employee__in=_people(args["employee"], active_only=False))
    if args.get("overdue_only"):
        rows = rows.exclude(status="done").filter(due_date__lt=business_today())
    if args.get("due_today"):
        rows = rows.filter(due_date=business_today())
    if args.get("due_date"):
        rows = rows.filter(due_date=_date(args["due_date"], "due_date"))
    rows = rows.order_by("due_date", "public_id")
    return {"total": rows.count(), "tasks": _task_rows(rows)}


def meetings_list(user, args):
    """Company-wide meetings with employee name, scheduled times, title, and note."""
    first, last = _range(args)
    rows = Meeting.objects.select_related("employee__user", "employee__department").filter(
        work_date__range=(first, last)
    )
    if args.get("employee"):
        rows = rows.filter(employee__in=_people(args["employee"], active_only=False))
    rows = rows.order_by("-work_date", "-start_at", "public_id")
    today = business_today()
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "total": rows.count(),
        "meetings": [
            {
                "employee": m.employee.user.full_name,
                "employeeId": m.employee.employee_code,
                "department": m.employee.department.name,
                "date": m.work_date.isoformat(),
                "startTime": _hhmm(m.start_at),
                "endTime": _hhmm(m.end_at),
                "title": m.title,
                "note": m.note or None,
                "isToday": m.work_date == today,
            }
            for m in rows[:MAX_ROWS]
        ],
    }


def find_employee(user, args):
    query = args.get("query")
    if not isinstance(query, str) or not query.strip():
        raise ToolError("query is required (a name, employee ID like IA-1024, or department).")
    matches = _people(query, active_only=False)
    return {
        "matches": [
            {
                **_person(e),
                "jobTitle": e.job_role.name,
                "joiningDate": e.joining_date.isoformat(),
                "status": e.status,
                "loginEnabled": e.user.is_active,
                "officeHours": f"{e.office_start:%H:%M}-{e.office_end:%H:%M}",
                "weeklyOff": list(e.weekly_off or []),
            }
            for e in matches[:10]
        ]
    }


MIN_GROUP_SIZE = 2  # a one-person department total would reveal that person's salary


def payroll_overview(user, args):
    employees = _people(active_only=True)
    totals, sizes = Counter(), Counter()
    for employee in employees:
        totals[employee.department.name] += employee.base_salary
        sizes[employee.department.name] += 1
    by_department = {
        name: str(totals[name])
        if sizes[name] >= MIN_GROUP_SIZE
        else f"hidden (fewer than {MIN_GROUP_SIZE} people)"
        for name in sorted(totals)
    }
    total = sum(totals.values(), Decimal(0))
    return {
        "note": "Monthly base salary totals only; individual salaries are not shared.",
        "activeEmployees": len(employees),
        "totalBaseSalary": str(total) if len(employees) >= MIN_GROUP_SIZE else "hidden",
        "baseSalaryByDepartment": by_department,
    }


# --- employee tools ----------------------------------------------------------------------


def my_attendance(user, args):
    employee = _own_employee(user)
    first, last = _range(args)
    statuses = _day_statuses([employee], first, last)
    days = []
    for (_pk, day), (status, record) in sorted(statuses.items(), key=lambda item: item[0][1]):
        row = {"date": day.isoformat(), "weekday": day.strftime("%a"), "status": status}
        if record is not None:
            row["checkIn"] = _hhmm(record.check_in_at)
            row["checkOut"] = _hhmm(record.check_out_at)
        days.append(row)
    counts = Counter(row["status"] for row in days if row["status"] != "weekly_off")
    return {"from": first.isoformat(), "to": last.isoformat(), "counts": dict(counts), "days": days}


def my_tasks(user, args):
    employee = _own_employee(user)
    rows = Task.objects.select_related("employee__user").filter(
        employee=employee, deleted_at__isnull=True
    )
    if args.get("status"):
        rows = rows.filter(status=args["status"])
    if args.get("due_today"):
        rows = rows.filter(due_date=business_today())
    if args.get("due_date"):
        rows = rows.filter(due_date=_date(args["due_date"], "due_date"))
    rows = rows.order_by("due_date", "public_id")
    return {"total": rows.count(), "tasks": _task_rows(rows)}


def my_meetings(user, args):
    """Your own meetings day by day in a date range."""
    employee = _own_employee(user)
    first, last = _range(args)
    rows = Meeting.objects.filter(
        employee=employee,
        work_date__range=(first, last),
    ).order_by("-work_date", "-start_at", "public_id")
    today = business_today()
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "total": rows.count(),
        "meetings": [
            {
                "date": m.work_date.isoformat(),
                "startTime": _hhmm(m.start_at),
                "endTime": _hhmm(m.end_at),
                "title": m.title,
                "note": m.note or None,
                "isToday": m.work_date == today,
            }
            for m in rows[:MAX_ROWS]
        ],
    }


def my_leave_requests(user, args):
    employee = _own_employee(user)
    rows = LeaveRequest.objects.filter(employee=employee).order_by("-from_date")[:MAX_ROWS]
    return {
        "requests": [
            {
                "fromDate": row.from_date.isoformat(),
                "toDate": row.to_date.isoformat(),
                "days": (row.to_date - row.from_date).days + 1,
                "status": row.status,
                "reason": row.reason,
            }
            for row in rows
        ]
    }


# --- registry ----------------------------------------------------------------------------

DATE = {"type": "string", "description": "Date as YYYY-MM-DD."}
RANGE = {
    "from_date": {"type": "string", "description": "First day, YYYY-MM-DD (default: 7 days ago)."},
    "to_date": {"type": "string", "description": "Last day, YYYY-MM-DD (default: today)."},
}
TASK_STATUS = {"type": "string", "enum": ["pending", "in_progress", "done", "blocked"]}


def _spec(name, description, properties=None, required=()):
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties or {},
                "required": list(required),
            },
        },
    }


ADMIN_TOOLS = {
    "attendance_on_date": (
        attendance_on_date,
        _spec(
            "attendance_on_date",
            "Who was on time, late, absent, on leave or off on one date, with names.",
            {"date": DATE},
            ["date"],
        ),
    ),
    "attendance_summary": (
        attendance_summary,
        _spec(
            "attendance_summary",
            "Per-employee counts of on-time, late, absent and leave days in a date range.",
            {
                **RANGE,
                "employee": {"type": "string", "description": "Optional name, ID or department."},
            },
        ),
    ),
    "leave_requests": (
        leave_requests,
        _spec(
            "leave_requests",
            "Leave requests overlapping a date range (default: last 30 days), with names.",
            {**RANGE, "status": {"type": "string", "enum": ["pending", "approved", "rejected"]}},
        ),
    ),
    "tasks": (
        tasks_list,
        _spec(
            "tasks",
            "Company tasks with owner, status, priority and due date.",
            {
                "status": TASK_STATUS,
                "employee": {"type": "string", "description": "Optional name, ID or department."},
                "overdue_only": {"type": "boolean"},
            },
        ),
    ),
    "find_employee": (
        find_employee,
        _spec(
            "find_employee",
            "Look up employees by name, employee ID or department (no salaries).",
            {"query": {"type": "string"}},
            ["query"],
        ),
    ),
    "payroll_overview": (
        payroll_overview,
        _spec("payroll_overview", "Company and department monthly base-salary totals."),
    ),
    "meetings": (
        meetings_list,
        _spec(
            "meetings",
            "Company meetings with employee name, scheduled times, title, and note.",
            {
                **RANGE,
                "employee": {"type": "string", "description": "Optional name, ID or department."},
            },
        ),
    ),
}

EMPLOYEE_TOOLS = {
    "my_attendance": (
        my_attendance,
        _spec("my_attendance", "Your own attendance day by day in a date range.", RANGE),
    ),
    "my_tasks": (
        my_tasks,
        _spec("my_tasks", "Your own tasks with status and due date.", {"status": TASK_STATUS}),
    ),
    "my_meetings": (
        my_meetings,
        _spec("my_meetings", "Your own meetings day by day in a date range.", RANGE),
    ),
    "my_leave_requests": (
        my_leave_requests,
        _spec("my_leave_requests", "Your own leave requests and their status."),
    ),
}

LABELS = {
    "attendance_on_date": "Checking attendance for {date}",
    "attendance_summary": "Summarising attendance",
    "leave_requests": "Checking leave requests",
    "tasks": "Looking through tasks",
    "meetings": "Checking company meetings",
    "find_employee": "Looking up {query}",
    "payroll_overview": "Adding up salary totals",
    "my_attendance": "Checking your attendance",
    "my_tasks": "Checking your tasks",
    "my_meetings": "Checking your meetings",
    "my_leave_requests": "Checking your leave",
}


def tools_for(user) -> dict:
    return ADMIN_TOOLS if user.role == "admin" else EMPLOYEE_TOOLS


def tool_specs(user) -> list[dict]:
    return [spec for _func, spec in tools_for(user).values()]


def parse_arguments(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        value = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def describe(name: str, args: dict) -> str:
    """A short progress line for the chat UI; never includes tool output."""
    template = LABELS.get(name, "Looking that up")
    try:
        return template.format(**{k: str(v)[:40] for k, v in args.items()}) + "…"
    except (KeyError, IndexError, ValueError):
        return template.split(" {", 1)[0] + "…"


def run_tool(user, name: str, args: dict) -> dict:
    """Run one allowed tool. Errors become a short message for the model, never a crash."""
    entry = tools_for(user).get(name)
    if entry is None:
        return {"error": "That tool is not available for this user."}
    func, _spec_ = entry
    try:
        return func(user, args)
    except ToolError as exc:
        return {"error": str(exc)}
    except Exception:  # noqa: BLE001 - a broken query must not take Istiak AI offline
        return {"error": "That data could not be read right now."}
