"""The short, allow-listed context Iris sees.

Only the signed-in user's own data goes into an employee prompt. For an admin, only
aggregate counts are used. Names in complaints, security material and other people's
private fields are never read into the prompt.
"""

import json

from core.errors import ContractError

MAX_CONTEXT_CHARS = 5000

EMPLOYEE_FIELDS = {
    "tasks": ("title", "client", "priority", "status", "due", "note"),
    "attendance": ("date", "status", "checkIn", "checkOut", "overtimeMinutes"),
    "points": ("date", "points", "reason"),
    "reports": ("date", "status", "dayNote", "done", "upcoming"),
    "payroll": (
        "month",
        "base",
        "bonus",
        "pointDeductions",
        "lateDeductionDays",
        "lateDeductions",
        "net",
    ),
}
ROW_LIMITS = {"tasks": 12, "attendance": 14, "points": 10, "reports": 5, "payroll": 4}


def _pick(row, keys):
    return {key: row[key] for key in keys if key in row}


def _rows(data, key):
    return [_pick(row, EMPLOYEE_FIELDS[key]) for row in (data.get(key) or [])[: ROW_LIMITS[key]]]


def employee_context(user):
    """MyData subset: own tasks, attendance, points, salary and reports only."""
    from dashboards.services import my_data

    try:
        data = my_data(user)
    except ContractError:
        return {"note": "No personal employee record is linked to this login."}
    return {
        "you": _pick(
            data.get("employee", {}),
            (
                "id",
                "fullName",
                "joiningDate",
                "status",
                "todayStatus",
                "officeStart",
                "officeEnd",
                "baseSalary",
            ),
        ),
        "jobTitle": data.get("roleName"),
        "company": _pick(
            data.get("settings", {}), ("name", "currency", "officeStart", "officeEnd")
        ),
        **{key: _rows(data, key) for key in EMPLOYEE_FIELDS},
    }


def admin_context():
    """AdminData / WorkData / dashboard summaries reduced to counts and totals."""
    from dashboards import services
    from people.models import Employee

    context = {"employeeCount": Employee.objects.count()}
    for name, summary in (
        ("dashboard", services.admin_dashboard),
        ("work", services.work_data),
        ("admin", services.admin_data),
    ):
        try:
            data = summary()
        except Exception:  # one broken aggregate must not take Iris offline
            continue
        if name == "dashboard":
            context["taskTotals"] = data.get("taskTotals")
            context["trends"] = data.get("trends")
            context["openTasks"] = [
                _pick(task, ("title", "status", "due")) for task in data.get("tasks", [])[:8]
            ]
            context["attendanceDays"] = len(data.get("attendance") or [])
        elif name == "work":
            context["openWorkTasks"] = len(data.get("tasks") or [])
            context["attendanceRecords"] = len(data.get("attendance") or [])
            context["lastSync"] = data.get("lastSync")
        else:
            context["complaintCount"] = len(data.get("complaints") or [])
            context["submittedReports"] = len(data.get("reports") or [])
            context["aiReports"] = len(data.get("aiReports") or [])
            context["finalizedPayrollMonths"] = len(data.get("finalized") or [])
    return context


def context_json(user) -> str:
    context = admin_context() if user.role == "admin" else employee_context(user)
    text = json.dumps(context, default=str, ensure_ascii=False)
    if len(text) > MAX_CONTEXT_CHARS:
        return text[:MAX_CONTEXT_CHARS] + "…"
    return text
