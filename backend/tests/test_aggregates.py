import pytest

from attendance.models import AttendanceRecord, OvertimeEntry
from complaints.models import Complaint
from core.tenancy import tenant_context
from kpi.models import AutomaticEvent, KpiCandidate, KpiRule, PointEntry
from payroll.models import SalaryIncrement
from people.models import Employee
from reports.models import DailyReport
from tasks.models import Task
from tests.conftest import csrf_client, make_employee, make_user, signed_in
from tests.test_dashboards import TODAY, demo  # noqa: F401 (demo is a fixture)

pytestmark = pytest.mark.django_db
ADMIN_KEYS = {
    "settings", "increments", "salaryHistory", "historicalPoints", "reports", "aiReports",
    "complaints",
    "resets", "security", "devices", "stellar", "finalized",
}  # fmt: skip
WORK_KEYS = {
    "tasks", "attendance", "overtime", "rules", "events", "points", "productivity",
    "lastSync", "kpiCandidates",
}  # fmt: skip
CALLS = ["/api/v1/admin", "/api/v1/admin/work"]


@pytest.mark.parametrize("path", CALLS)
def test_signed_out_is_401(path):
    assert csrf_client().get(path).status_code == 401


@pytest.mark.parametrize("path", CALLS)
def test_employee_is_403(company_a, path):
    employee = make_employee(company_a, "IA-0001", "agg.employee")
    assert signed_in(employee.user).get(path).status_code == 403


def test_unknown_admin_route_is_404_and_empty_company_works(company_a):
    admin = signed_in(make_user(company_a, "agg.admin", role="admin"))
    assert admin.get("/api/v1/admin/missing-aggregate").status_code == 404
    assert set(admin.get("/api/v1/admin").json()) == ADMIN_KEYS
    work = admin.get("/api/v1/admin/work").json()
    assert set(work) == WORK_KEYS and work["attendance"] == [] and work["lastSync"] == ""


def test_admin_data_matches_the_seed(demo):  # noqa: F811
    company, admin, _ = demo
    body = admin.get("/api/v1/admin").json()
    assert set(body) == ADMIN_KEYS
    assert body["settings"]["stellarKey"] in ("configured", "not_set")
    with tenant_context(company):
        assert len(body["increments"]) == SalaryIncrement.objects.count()
        assert len(body["complaints"]) == Complaint.objects.count() == 25
        assert len(body["security"]) == Employee.objects.count()
        old = PointEntry.objects.filter(entry_date__lt=TODAY.replace(day=1)).count()
        assert len(body["historicalPoints"]) == old
    assert all(p["date"] < "2026-11-01" for p in body["historicalPoints"])
    hidden = next(c for c in body["complaints"] if c["id"] == "C-0139")
    assert hidden["hideName"] and hidden["employeeId"] == "IA-1024"  # admin still sees the author
    assert any(m["internal"] for c in body["complaints"] for m in c["messages"])
    assert body["aiReports"] == body["devices"] == []
    with tenant_context(company):
        assert len(body["reports"]) == DailyReport.objects.filter(status="submitted").count()
    assert {r["summary"] for r in body["reports"]} == {"summary not available"}  # no AI in tests
    assert {"employeeId", "backupCodesLeft"} <= set(body["security"][0])


def test_work_data_matches_the_seed(demo):  # noqa: F811
    company, admin, _ = demo
    body = admin.get("/api/v1/admin/work").json()
    assert set(body) == WORK_KEYS
    with tenant_context(company):
        assert len(body["tasks"]) == Task.objects.filter(deleted_at__isnull=True).count()
        assert len(body["overtime"]) == OvertimeEntry.objects.count()
        assert len(body["rules"]) == KpiRule.objects.filter(archived_at__isnull=True).count()
        assert len(body["events"]) == AutomaticEvent.objects.count()
        assert len(body["points"]) == PointEntry.objects.count()
        assert len(body["kpiCandidates"]) == KpiCandidate.objects.count()
        recorded = AttendanceRecord.objects.filter(work_date__lte=TODAY).count()
    assert len(body["attendance"]) == recorded
    assert body["productivity"]
    assert all(
        0 <= row["score"] <= 100 and row["date"] < TODAY.isoformat() for row in body["productivity"]
    )
    pending = [c for c in body["kpiCandidates"] if c["status"] == "pending"]
    assert pending, "seed_demo leaves pending KPI candidates"
