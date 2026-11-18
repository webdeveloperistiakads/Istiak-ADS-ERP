import datetime as dt
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from ai import productivity
from attendance.models import AttendanceRecord
from core.tenancy import tenant_context
from people.models import Employee
from reports.models import DailyReport
from tests.conftest import csrf_client, make_employee, make_user, signed_in
from tests.test_dashboards import TODAY, demo  # noqa: F401

pytestmark = pytest.mark.django_db
EXAMPLE = dict(
    date="2026-11-09",
    scheduledSeconds=28800,
    workingSeconds=27000,
    breakSeconds=1800,
    meetingSeconds=1800,
    approvedOvertimeSeconds=0,
    doneCount=5,
    upcomingCount=3,
    reportSubmitted=True,
)
PATHS = [
    "/api/v1/me/productivity",
    "/api/v1/admin/employees/IA-0001/productivity",
    "/api/v1/leaderboards/productivity",
]


def test_frontend_spec_example_and_missing_days():
    assert productivity.score_day(EXAMPLE)[0] == 87
    missing = {
        **EXAMPLE,
        "workingSeconds": 0,
        "breakSeconds": 0,
        "meetingSeconds": 0,
        "reportSubmitted": False,
    }
    first = dt.date(2026, 11, 8)
    score = productivity.score_period("IA-0001", first, first, [EXAMPLE, missing])
    assert score["score"] == 44 and score["coverage"] == 0.5 and score["eligibleDays"] == 2
    assert productivity.score_day({**EXAMPLE, "scheduledSeconds": 0})[0] is None
    assert productivity.score_day({**EXAMPLE, "meetingSeconds": 27000})[1][
        "meetingBalance"
    ] == pytest.approx(0.4)
    overtime = productivity.score_day({**EXAMPLE, "approvedOvertimeSeconds": 3600})[1]
    assert overtime["workCoverage"] == pytest.approx(23400 / 28800)
    assert (
        productivity.score_day({**EXAMPLE, "approvedOvertimeSeconds": 99999})[1][
            "overtimeContribution"
        ]
        == 1
    )


@pytest.mark.parametrize("path", PATHS)
def test_signed_out_401(path):
    assert csrf_client().get(path).status_code == 401


def test_role_tenant_and_validation(company_a, company_b):
    employee = make_employee(company_a, "IA-0001", "productivity.employee")
    foreign = make_employee(company_b, "IA-9999", "productivity.foreign")
    admin = signed_in(make_user(company_a, "productivity.admin", role="admin"))
    own = signed_in(employee.user)
    assert own.get(PATHS[1]).status_code == 403
    assert admin.get(PATHS[0]).status_code == 403
    assert admin.get("/api/v1/admin/employees/IA-9999/productivity").status_code == 404
    assert own.get(PATHS[0] + "?period=invalid").status_code == 422
    assert admin.get(PATHS[1] + "?period=invalid").status_code == 422
    assert own.get(PATHS[2] + "?period=invalid").status_code == 422
    rows = own.get(PATHS[2]).json()
    assert {r["employee"]["id"] for r in rows} == {employee.employee_code}
    assert foreign.employee_code not in str(rows)
    assert all("inputs" not in r and "baseSalary" not in str(r) for r in rows)
    assert all(set(r["employee"]) == {"id", "fullName", "departmentId", "avatarTone"} for r in rows)


def test_complete_days_leave_off_and_no_evidence(company_a):
    employee = make_employee(company_a, "IA-0001", "productive")
    employee.joining_date = dt.date(2026, 11, 9)
    employee.save()
    with tenant_context(company_a):
        AttendanceRecord.objects.create(
            employee=employee, work_date=dt.date(2026, 11, 10), status="leave"
        )
        result = productivity.details(employee, "weekly", dt.date(2026, 11, 12))
        assert [r["date"] for r in result["inputs"]] == ["2026-11-09", "2026-11-11"]
        assert result["score"] == 0 and result["coverage"] == 0
        monday = productivity.details(employee, "weekly", dt.date(2026, 11, 9))
        assert monday["score"] is None and monday["eligibleDays"] == 0


def test_seed_inputs_and_scores_match_actual_frontend_formula(demo, monkeypatch):  # noqa: F811
    company, admin, own = demo
    monkeypatch.setattr(productivity, "business_today", lambda: TODAY)
    frontend = Path(__file__).resolve().parents[2] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/typescript").exists():
        pytest.skip(
            "Frontend formula oracle requires Node and existing frontend TypeScript install"
        )
    with tenant_context(company):
        employee = Employee.objects.get(employee_code="IA-1024")
        result = productivity.details(employee, "monthly", TODAY)
        submitted = DailyReport.objects.get(employee=employee, report_date=dt.date(2026, 11, 9))
        day = next(r for r in result["inputs"] if r["date"] == "2026-11-09")
        assert day["workingSeconds"] == submitted.time_snapshot.working_seconds
        assert day["scheduledSeconds"] == submitted.scheduled_seconds
        cases = [result]
        for person in Employee.objects.all():
            cases.append(productivity.details(person, "weekly", TODAY))
    script = r"""
const fs = require('fs'), ts = require('typescript'), Module = require('module');
const source = fs.readFileSync('src/lib/logic/productivity.ts', 'utf8');
const opts = {compilerOptions: {module: ts.ModuleKind.CommonJS}};
const js = ts.transpileModule(source, opts).outputText;
const oracle = new Module('productivity-oracle'); oracle._compile(js, 'productivity-oracle.cjs');
const cases = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(cases.map(c => oracle.exports.scorePeriod(
  c.employeeId, {from:c.from, to:c.to}, c.inputs))));
"""
    process = subprocess.run(
        ["node", "-e", script],
        input=json.dumps(cases),
        text=True,
        capture_output=True,
        cwd=frontend,
        check=True,
        timeout=30,
    )
    expected = json.loads(process.stdout)
    for actual, oracle in zip(cases, expected, strict=True):
        assert actual["score"] == oracle["score"]
        assert actual["components"] == pytest.approx(oracle["components"])
        assert actual["coverage"] == oracle["coverage"]
    api = own.get("/api/v1/me/productivity?period=monthly").json()
    assert api["score"] == result["score"]
    assert admin.get("/api/v1/admin/employees/IA-1024/productivity?period=monthly").json() == api
    public = own.get("/api/v1/leaderboards/productivity?period=monthly").json()
    assert next(r for r in public if r["employee"]["id"] == "IA-1024")["score"] == result["score"]
    aggregate = own.get("/api/v1/me").json()
    assert aggregate["leaderboard"]["productivity"]["monthly"] == public


def test_ties_have_competition_ranks(company_a, monkeypatch):
    for code in ("IA-0001", "IA-0002", "IA-0003"):
        make_employee(company_a, code, code)
    monkeypatch.setattr(
        productivity,
        "details",
        lambda employee, **kw: {
            "score": 80 if employee.employee_code != "IA-0003" else 50,
            "coverage": 1,
        },
    )
    with tenant_context(company_a):
        rows = productivity.ranks(productivity.staff(), TODAY, TODAY)
    assert [r["rank"] for r in rows] == [1, 1, 3]
