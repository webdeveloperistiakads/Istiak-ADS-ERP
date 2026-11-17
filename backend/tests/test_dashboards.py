import datetime as dt
import io

import pytest
from django.core.management import call_command

from accounts.models import User
from attendance.models import AttendanceRecord
from core.models import Company
from core.tenancy import tenant_context
from kpi.models import PointEntry
from people.models import Employee
from reports.models import DailyReport
from tasks.models import Task
from tests.conftest import csrf_client, make_employee, make_user, signed_in

pytestmark = pytest.mark.django_db
TODAY = dt.date(2026, 11, 10)
CALLS = ["/api/v1/admin/dashboard", "/api/v1/me"]


@pytest.fixture
def demo(settings, monkeypatch):
    from django.utils import timezone

    import attendance.policy
    import attendance.views
    import dashboards.services

    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    for module in (attendance.policy, attendance.views, dashboards.services):
        monkeypatch.setattr(module, "business_today", lambda: TODAY)
    monkeypatch.setattr(timezone, "now", lambda: dt.datetime(2026, 11, 10, 12, tzinfo=dt.UTC))
    company = Company.objects.get(slug="istiak-ads-demo")
    admin = signed_in(User.objects.get(username="sadia.karim"))
    rahim = signed_in(User.objects.get(username="rahim.uddin"))
    return company, admin, rahim


@pytest.mark.parametrize("path", CALLS)
def test_signed_out_is_401(path):
    assert csrf_client().get(path).status_code == 401


def test_wrong_role_is_403_and_missing_profile_is_404(company_a):
    admin = signed_in(make_user(company_a, "dash.admin", role="admin"))
    employee = signed_in(make_employee(company_a, "IA-0001", "dash.employee").user)
    assert employee.get("/api/v1/admin/dashboard").status_code == 403
    assert admin.get("/api/v1/me").status_code == 403
    orphan = signed_in(make_user(company_a, "no.profile"))
    assert orphan.get("/api/v1/me").status_code == 404
    assert employee.get("/api/v1/me").status_code == 200


def test_admin_dashboard_numbers_match_the_seed(demo):
    company, admin, _ = demo
    body = admin.get("/api/v1/admin/dashboard").json()
    assert set(body) == {
        "trends", "taskTotals", "attendance", "summaries", "overtime", "tasks", "activity",
        "complaints",
    }  # fmt: skip
    assert len(body["attendance"]) == 30 and body["attendance"][-1]["date"] == "2026-11-10"
    today = body["attendance"][-1]["records"]
    with tenant_context(company):
        recorded = AttendanceRecord.objects.filter(work_date=TODAY).exclude(status="weekly_off")
        assert len(today) == recorded.count()
        open_tasks = Task.objects.filter(deleted_at__isnull=True).exclude(status="done")
        assert body["taskTotals"] == {
            "pending": open_tasks.count(),
            "overdue": open_tasks.filter(due_date__lt=TODAY).count(),
            "dueWeek": open_tasks.filter(
                due_date__range=(TODAY, TODAY + dt.timedelta(days=6))
            ).count(),
        }
        assert len(body["summaries"]) == Employee.objects.count()
        latest = PointEntry.objects.order_by("-entry_date", "-created_at", "public_id").first()
    statuses = [r["status"] for r in today]
    yesterday = [r["status"] for r in body["attendance"][-2]["records"]]
    present = lambda rows: sum(s in ("on_time", "late") for s in rows)  # noqa: E731
    assert body["trends"]["present"] == present(statuses) - present(yesterday)
    assert body["trends"]["late"] == statuses.count("late") - yesterday.count("late")
    assert body["trends"]["overtimeMinutes"] is None  # no overtime history before 4 Nov
    assert body["activity"][0]["employeeId"] == latest.employee.employee_code
    assert len(body["activity"]) == 6 and len(body["complaints"]) == 5
    assert body["complaints"][0] == {
        "employeeId": "IA-1016",
        "title": "AC in editing room not working",
        "when": "1 h ago",
        "status": "review",
    }
    assert "employeeId" not in body["complaints"][1]  # the anonymous mock complaint
    assert all(row["minutes"] > 0 for row in body["overtime"])
    rahim = next(s for s in body["summaries"] if s["employeeId"] == "IA-1024")
    salary = admin.get("/api/v1/employees/IA-1024/salary?month=2026-11").json()
    assert salary["net"] == 32233
    assert (rahim["pointsEarned"], rahim["pointsDeducted"], rahim["lateDays"]) == (18, 5, 3)


def test_my_data_is_own_plus_public_only(demo):
    company, _, rahim = demo
    body = rahim.get("/api/v1/me").json()
    assert body["employee"]["id"] == "IA-1024" and body["roleName"] == "Media Buyer"
    for key in ("tasks", "attendance", "points", "increments", "reports"):
        assert body[key] and {row["employeeId"] for row in body[key]} == {"IA-1024"}
    with tenant_context(company):
        mine = Employee.objects.get(employee_code="IA-1024")
        assert len(body["reports"]) == DailyReport.objects.filter(employee=mine).count()
        assert len(body["points"]) == PointEntry.objects.filter(employee=mine).count()
        assert len(body["colleagues"]) == Employee.objects.count() - 1
    assert all(
        set(c) == {"id", "fullName", "departmentId", "avatarTone"} for c in body["colleagues"]
    )
    assert [row["month"] for row in body["payroll"]] == ["2026-08", "2026-09", "2026-10", "2026-11"]
    assert body["payroll"][-1]["net"] == 32233 and body["payroll"][-1]["base"] == 32000
    complaints = {c["id"]: c for c in body["complaints"]}
    assert complaints["C-0139"]["authorLabel"] == "You (hidden)"
    assert complaints["C-0143"]["authorLabel"] == "Anonymous"
    assert "Called Hasan Electric" not in str(body["complaints"])  # internal note
    assert body["complaintDraft"] is None
    assert body["earlyTaskRule"] == {"hours": 24, "points": 2}
    assert set(body["leaderboard"]) == {"kpi", "productivity"}
    assert body["leaderboard"]["kpi"]["monthly"][0]["employee"]["id"] == "IA-1001"
    assert set(body["security"]) >= {"backupCodesLeft", "passwordChangedOn", "authenticatorDevice"}
    assert "baseSalary" not in str(body["colleagues"])
