"""Phase 1: Exhaustive Data Access Security Audit Tests.

Fixtures: 1 admin + employees A and B in the same company.
Covers:
- Employee A reading or updating B's record by ID -> 403 or 404
- Employee A's list endpoints never contain B's rows
- Admin can read A's and B's records
- An employee calling an admin route -> 403; no auth -> 401
- Leaderboards and complaints are readable by both employees
- Resources covered: tasks, attendance, leave, salary, points, reports, meetings,
  lunch/breaks, notifications, Istiak AI chats, files.
"""

import datetime as dt
import uuid

import pytest
from django.utils import timezone

from assistant.models import Conversation
from attendance.models import (
    AttendanceRecord,
    BreakEntry,
    LeaveRequest,
    Meeting,
)
from attendance.policy import business_tz
from core.tenancy import tenant_context
from kpi.models import PointEntry
from notifications.models import Notification, NotificationReceipt
from reports.models import DailyReport, ReportTimeSnapshot
from tasks.models import IrisTaskDraft, Task
from tests.conftest import csrf_client, csrf_headers, make_employee, make_user, signed_in

pytestmark = pytest.mark.django_db


def post_json(client, url, data=None):
    client.get("/api/v1/auth/csrf")
    return client.post(url, data or {}, content_type="application/json", **csrf_headers(client))


def patch_json(client, url, data=None):
    client.get("/api/v1/auth/csrf")
    return client.patch(url, data or {}, content_type="application/json", **csrf_headers(client))


def put_json(client, url, data=None):
    client.get("/api/v1/auth/csrf")
    return client.put(url, data or {}, content_type="application/json", **csrf_headers(client))


def delete_json(client, url):
    client.get("/api/v1/auth/csrf")
    return client.delete(url, **csrf_headers(client))


@pytest.fixture
def env(company_a):
    admin_user = make_user(company_a, "sec.admin", role="admin")
    emp_a = make_employee(company_a, "IA-0001", "sec.alice")
    emp_b = make_employee(company_a, "IA-0002", "sec.bob")
    return {
        "company": company_a,
        "admin": admin_user,
        "emp_a": emp_a,
        "emp_b": emp_b,
        "client_admin": signed_in(admin_user),
        "client_a": signed_in(emp_a.user),
        "client_b": signed_in(emp_b.user),
        "anon": csrf_client(),
    }


# ==============================================================================
# 1. TASKS
# ==============================================================================
def test_tasks_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    task_a = Task.all_companies.create(
        company=company,
        public_id=f"task-{uuid.uuid4().hex[:10]}",
        employee=emp_a,
        created_by=emp_a.user,
        title="Alice Task",
        priority="medium",
        status="not_started",
        due_date=dt.date(2026, 11, 25),
    )
    task_b = Task.all_companies.create(
        company=company,
        public_id=f"task-{uuid.uuid4().hex[:10]}",
        employee=emp_b,
        created_by=emp_b.user,
        title="Bob Task",
        priority="high",
        status="not_started",
        due_date=dt.date(2026, 11, 26),
    )

    # 1. A's list never contains B's tasks
    res_list_a = client_a.get("/api/v1/me/tasks")
    assert res_list_a.status_code == 200
    task_ids_a = [t["id"] for t in res_list_a.json()]
    assert task_a.public_id in task_ids_a
    assert task_b.public_id not in task_ids_a

    # 2. A updating B's task -> 404
    assert (
        patch_json(
            client_a, f"/api/v1/me/tasks/{task_b.public_id}", {"title": "Hacked"}
        ).status_code
        == 404
    )
    assert (
        patch_json(
            client_a, f"/api/v1/me/tasks/{task_b.public_id}/date", {"due": "2026-11-28"}
        ).status_code
        == 404
    )
    assert (
        patch_json(
            client_a, f"/api/v1/me/tasks/{task_b.public_id}/status", {"status": "in_progress"}
        ).status_code
        == 404
    )
    assert delete_json(client_a, f"/api/v1/me/tasks/{task_b.public_id}").status_code == 404

    # 3. A starting B's task -> 403
    assert post_json(client_a, f"/api/v1/tasks/{task_b.public_id}/start").status_code == 403

    # 4. Admin can read both A's and B's tasks
    res_admin_a = client_admin.get(f"/api/v1/admin/tasks/{task_a.public_id}")
    assert res_admin_a.status_code == 200
    assert res_admin_a.json()["id"] == task_a.public_id

    res_admin_b = client_admin.get(f"/api/v1/admin/tasks/{task_b.public_id}")
    assert res_admin_b.status_code == 200
    assert res_admin_b.json()["id"] == task_b.public_id

    # 5. Admin task list with filter
    res_filter_a = client_admin.get(f"/api/v1/admin/tasks?employeeId={emp_a.employee_code}")
    assert res_filter_a.status_code == 200
    filter_ids = [t["id"] for t in res_filter_a.json()]
    assert task_a.public_id in filter_ids
    assert task_b.public_id not in filter_ids


# ==============================================================================
# 2. ATTENDANCE
# ==============================================================================
def test_attendance_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    day = dt.date(2026, 11, 10)
    now = timezone.now()
    AttendanceRecord.all_companies.create(
        company=company,
        employee=emp_a,
        work_date=day,
        check_in_at=now,
        status="on_time",
    )
    AttendanceRecord.all_companies.create(
        company=company,
        employee=emp_b,
        work_date=day,
        check_in_at=now,
        status="on_time",
    )

    # 1. A's list has only A's attendance
    res_a = client_a.get("/api/v1/me/attendance?month=2026-11")
    assert res_a.status_code == 200
    records = res_a.json()["records"]
    assert any(r["employeeId"] == emp_a.employee_code for r in records)
    assert not any(r["employeeId"] == emp_b.employee_code for r in records)

    # 2. A accessing B's attendance endpoint directly -> 404
    res_probe_b = client_a.get(f"/api/v1/employees/{emp_b.employee_code}/attendance?month=2026-11")
    assert res_probe_b.status_code == 404

    # 3. Admin can read both
    assert (
        client_admin.get(
            f"/api/v1/employees/{emp_a.employee_code}/attendance?month=2026-11"
        ).status_code
        == 200
    )
    assert (
        client_admin.get(
            f"/api/v1/employees/{emp_b.employee_code}/attendance?month=2026-11"
        ).status_code
        == 200
    )

    # 4. Admin route forbidden to employee
    assert client_a.get("/api/v1/admin/attendance?month=2026-11").status_code == 403


# ==============================================================================
# 3. LEAVE
# ==============================================================================
def test_leave_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    now = timezone.now()
    leave_a = LeaveRequest.all_companies.create(
        company=company,
        public_id=f"lv-{uuid.uuid4().hex[:10]}",
        employee=emp_a,
        from_date=dt.date(2026, 11, 20),
        to_date=dt.date(2026, 11, 21),
        type="paid",
        reason="Alice personal leave",
        status="pending",
        requested_at=now,
    )
    leave_b = LeaveRequest.all_companies.create(
        company=company,
        public_id=f"lv-{uuid.uuid4().hex[:10]}",
        employee=emp_b,
        from_date=dt.date(2026, 11, 22),
        to_date=dt.date(2026, 11, 23),
        type="paid",
        reason="Bob medical leave",
        status="pending",
        requested_at=now,
    )

    # 1. A's list never contains B's leave
    res_a = client_a.get("/api/v1/me/leave")
    assert res_a.status_code == 200
    ids_a = [item["id"] for item in res_a.json()]
    assert leave_a.public_id in ids_a
    assert leave_b.public_id not in ids_a

    # 2. A calling admin leave routes -> 403
    assert client_a.get("/api/v1/admin/leave").status_code == 403
    assert (
        post_json(
            client_a, f"/api/v1/admin/leave/{leave_b.public_id}/decision", {"status": "approved"}
        ).status_code
        == 403
    )

    # 3. Admin can read both and decide
    res_admin = client_admin.get("/api/v1/admin/leave")
    assert res_admin.status_code == 200
    admin_ids = [item["id"] for item in res_admin.json()]
    assert leave_a.public_id in admin_ids
    assert leave_b.public_id in admin_ids


# ==============================================================================
# 4. SALARY & PAYSLIP
# ==============================================================================
def test_salary_and_payslip_security(env):
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    # 1. A can read own salary & payslip
    assert client_a.get("/api/v1/me/salary").status_code == 200
    assert client_a.get("/api/v1/me/salary/payslip").status_code == 200
    assert client_a.get(f"/api/v1/employees/{emp_a.employee_code}/salary").status_code == 200
    assert (
        client_a.get(f"/api/v1/employees/{emp_a.employee_code}/salary/payslip").status_code == 200
    )

    # 2. A probing B's salary & payslip -> 404
    assert client_a.get(f"/api/v1/employees/{emp_b.employee_code}/salary").status_code == 404
    assert (
        client_a.get(f"/api/v1/employees/{emp_b.employee_code}/salary/payslip").status_code == 404
    )

    # 3. Admin can read both
    assert client_admin.get(f"/api/v1/employees/{emp_a.employee_code}/salary").status_code == 200
    assert client_admin.get(f"/api/v1/employees/{emp_b.employee_code}/salary").status_code == 200
    assert (
        client_admin.get(f"/api/v1/employees/{emp_a.employee_code}/salary/payslip").status_code
        == 200
    )
    assert (
        client_admin.get(f"/api/v1/employees/{emp_b.employee_code}/salary/payslip").status_code
        == 200
    )

    # 4. A calling admin salary mutations -> 403
    assert (
        post_json(
            client_a, f"/api/v1/admin/employees/{emp_b.employee_code}/increments", {"amount": 5000}
        ).status_code
        == 403
    )
    assert post_json(client_a, "/api/v1/admin/payroll/2026-11/finalize", {}).status_code == 403


# ==============================================================================
# 5. POINTS & KPI
# ==============================================================================
def test_points_and_kpi_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    pt_a = PointEntry.all_companies.create(
        company=company,
        public_id=f"pt-{uuid.uuid4().hex[:10]}",
        employee=emp_a,
        points=5,
        reason="Alice high productivity",
        entry_date=dt.date(2026, 11, 15),
        entry_time=dt.time(12, 0),
        source_kind="manual",
        rule_name="Manual",
        by_name="Admin",
        idempotency_key=uuid.uuid4().hex,
    )
    pt_b = PointEntry.all_companies.create(
        company=company,
        public_id=f"pt-{uuid.uuid4().hex[:10]}",
        employee=emp_b,
        points=10,
        reason="Bob perfect attendance",
        entry_date=dt.date(2026, 11, 15),
        entry_time=dt.time(12, 0),
        source_kind="manual",
        rule_name="Manual",
        by_name="Admin",
        idempotency_key=uuid.uuid4().hex,
    )

    # 1. A gets only A's points
    res_a = client_a.get("/api/v1/me/points?month=2026-11")
    assert res_a.status_code == 200
    pts_a = [p["id"] for p in res_a.json()]
    assert pt_a.public_id in pts_a
    assert pt_b.public_id not in pts_a

    # 2. A probing B's points -> 404
    assert (
        client_a.get(f"/api/v1/employees/{emp_b.employee_code}/points?month=2026-11").status_code
        == 404
    )

    # 3. Admin can read both
    assert (
        client_admin.get(
            f"/api/v1/employees/{emp_a.employee_code}/points?month=2026-11"
        ).status_code
        == 200
    )
    assert (
        client_admin.get(
            f"/api/v1/employees/{emp_b.employee_code}/points?month=2026-11"
        ).status_code
        == 200
    )

    # 4. A calling admin points routes -> 403
    assert (
        post_json(
            client_a,
            "/api/v1/admin/points/manual",
            {"employeeId": emp_b.employee_code, "points": 5, "reason": "test"},
        ).status_code
        == 403
    )
    assert client_a.get("/api/v1/admin/kpi/rules").status_code == 403


# ==============================================================================
# 6. REPORTS
# ==============================================================================
def test_reports_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    day = dt.date(2026, 11, 12)
    rep_a = DailyReport.all_companies.create(
        company=company,
        public_id=f"dr-{uuid.uuid4().hex[:10]}",
        employee=emp_a,
        report_date=day,
        status="submitted",
        name_snapshot=emp_a.user.full_name,
        username_snapshot=emp_a.user.username,
        role_snapshot=emp_a.job_role.name,
        submitted_at=timezone.now(),
    )
    ReportTimeSnapshot.all_companies.create(
        company=company,
        daily_report=rep_a,
        gross_seconds=0,
        break_seconds=0,
        working_seconds=0,
        meeting_seconds=0,
        approved_overtime_seconds=0,
        attendance_source_version=1,
        captured_at=timezone.now(),
    )
    rep_b = DailyReport.all_companies.create(
        company=company,
        public_id=f"dr-{uuid.uuid4().hex[:10]}",
        employee=emp_b,
        report_date=day,
        status="submitted",
        name_snapshot=emp_b.user.full_name,
        username_snapshot=emp_b.user.username,
        role_snapshot=emp_b.job_role.name,
        submitted_at=timezone.now(),
    )
    ReportTimeSnapshot.all_companies.create(
        company=company,
        daily_report=rep_b,
        gross_seconds=0,
        break_seconds=0,
        working_seconds=0,
        meeting_seconds=0,
        approved_overtime_seconds=0,
        attendance_source_version=1,
        captured_at=timezone.now(),
    )

    # 1. A's list has only A's reports
    res_list_a = client_a.get("/api/v1/me/reports")
    assert res_list_a.status_code == 200
    ids_a = [r["id"] for r in res_list_a.json()["items"]]
    assert rep_a.public_id in ids_a
    assert rep_b.public_id not in ids_a

    # 2. A reading B's report -> 404
    assert client_a.get(f"/api/v1/reports/{rep_b.public_id}").status_code == 404

    # 3. Admin can read B's report
    assert client_admin.get(f"/api/v1/reports/{rep_b.public_id}").status_code == 200

    # 4. A calling admin reports list -> 403
    assert client_a.get("/api/v1/admin/reports").status_code == 403


# ==============================================================================
# 7. MEETINGS
# ==============================================================================
def test_meetings_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    now = timezone.now()
    day = now.astimezone(business_tz()).date()
    meeting_a = Meeting.all_companies.create(
        company=company,
        public_id=f"mt-{uuid.uuid4().hex[:10]}",
        employee=emp_a,
        work_date=day,
        start_at=now,
        end_at=now + dt.timedelta(minutes=30),
        title="Alice Sync",
    )
    meeting_b = Meeting.all_companies.create(
        company=company,
        public_id=f"mt-{uuid.uuid4().hex[:10]}",
        employee=emp_b,
        work_date=day,
        start_at=now,
        end_at=now + dt.timedelta(minutes=45),
        title="Bob Client Call",
    )

    # 1. A's list has only A's meetings
    res_a = client_a.get(f"/api/v1/me/meetings?from={day}&to={day}")
    assert res_a.status_code == 200
    meeting_ids_a = [m["id"] for m in res_a.json()]
    assert meeting_a.public_id in meeting_ids_a
    assert meeting_b.public_id not in meeting_ids_a

    # 2. A updating B's meeting -> 404
    assert (
        patch_json(
            client_a, f"/api/v1/me/meetings/{meeting_b.public_id}", {"title": "Changed"}
        ).status_code
        == 404
    )

    # 3. A calling admin meetings -> 403
    assert client_a.get("/api/v1/admin/meetings").status_code == 403

    # 4. Admin reading B's meetings -> 200
    res_admin_b = client_admin.get(
        f"/api/v1/admin/meetings?employeeId={emp_b.employee_code}&from={day}&to={day}"
    )
    assert res_admin_b.status_code == 200
    assert any(m["id"] == meeting_b.public_id for m in res_admin_b.json())


# ==============================================================================
# 8. BREAKS / LUNCH
# ==============================================================================
def test_breaks_security(env):
    company = env["company"]
    client_a = env["client_a"]
    client_admin = env["client_admin"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    now = timezone.now()
    BreakEntry.all_companies.create(
        company=company,
        public_id=f"brk-{uuid.uuid4().hex[:10]}",
        employee=emp_a,
        started_at=now - dt.timedelta(minutes=20),
    )
    brk_b = BreakEntry.all_companies.create(
        company=company,
        public_id=f"brk-{uuid.uuid4().hex[:10]}",
        employee=emp_b,
        started_at=now - dt.timedelta(minutes=15),
    )

    # 1. A stopping B's break -> 404
    assert post_json(client_a, f"/api/v1/me/breaks/{brk_b.public_id}/stop", {}).status_code == 404

    # 2. A calling admin breaks -> 403
    assert client_a.get("/api/v1/admin/breaks/active").status_code == 403
    assert (
        client_a.get(f"/api/v1/admin/breaks?from={now.date()}&to={now.date()}").status_code == 403
    )
    assert (
        post_json(
            client_a, f"/api/v1/admin/breaks/{brk_b.public_id}/end", {"reason": "Overbreak"}
        ).status_code
        == 403
    )

    # 3. Admin can read active breaks
    res_admin = client_admin.get("/api/v1/admin/breaks/active")
    assert res_admin.status_code == 200


# ==============================================================================
# 9. NOTIFICATIONS
# ==============================================================================
def test_notifications_security(env):
    company = env["company"]
    client_a = env["client_a"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    now = timezone.now()
    notif_a = Notification.all_companies.create(
        company=company,
        public_id=f"nt-{uuid.uuid4().hex[:10]}",
        event_key=f"ev-{uuid.uuid4().hex[:10]}",
        title="Notice for Alice",
        body="Alice body",
        audience="employee",
        occurred_at=now,
    )
    NotificationReceipt.all_companies.create(
        company=company,
        notification=notif_a,
        user=emp_a.user,
    )

    notif_b = Notification.all_companies.create(
        company=company,
        public_id=f"nt-{uuid.uuid4().hex[:10]}",
        event_key=f"ev-{uuid.uuid4().hex[:10]}",
        title="Notice for Bob",
        body="Bob body",
        audience="employee",
        occurred_at=now,
    )
    NotificationReceipt.all_companies.create(
        company=company,
        notification=notif_b,
        user=emp_b.user,
    )

    # 1. A's notifications list only has A's notice
    res_a = client_a.get("/api/v1/notifications")
    assert res_a.status_code == 200
    ids_a = [n["id"] for n in res_a.json()]
    assert notif_a.public_id in ids_a
    assert notif_b.public_id not in ids_a

    # 2. A marking B's notice read -> 404
    assert (
        post_json(client_a, f"/api/v1/notifications/{notif_b.public_id}/read", {}).status_code
        == 404
    )


# ==============================================================================
# 10. IRIS CHATS & DRAFTS
# ==============================================================================
def test_iris_chats_and_drafts_security(env):
    company = env["company"]
    client_a = env["client_a"]
    env["client_b"]
    emp_a = env["emp_a"]
    emp_b = env["emp_b"]

    with tenant_context(company.pk):
        Conversation.objects.create(
            user=emp_a.user,
            title="Alice Chat",
        )
        conv_b = Conversation.objects.create(
            user=emp_b.user,
            title="Bob Chat",
        )

    batch_b = IrisTaskDraft.all_companies.create(
        company=company,
        user=emp_b.user,
        payload=[
            {
                "improved_title": "Bob Confidential Task",
                "assignees": [{"id": emp_b.id, "name": emp_b.user.full_name}],
                "estimated_minutes": 120,
                "priority": "medium",
                "status": "open",
            }
        ],
        expires_at=timezone.now() + dt.timedelta(minutes=30),
    )

    # 1. A reading B's conversation -> 404
    assert client_a.get(f"/api/v1/assistant/conversations/{conv_b.public_id}").status_code == 404
    assert (
        patch_json(
            client_a, f"/api/v1/assistant/conversations/{conv_b.public_id}", {"title": "Stolen"}
        ).status_code
        == 404
    )
    assert (
        delete_json(client_a, f"/api/v1/assistant/conversations/{conv_b.public_id}").status_code
        == 404
    )

    # 2. A reading or confirming B's draft batch -> 404
    assert client_a.get(f"/api/v1/iris/task-drafts/{batch_b.id}").status_code == 404
    assert (
        post_json(
            client_a, f"/api/v1/iris/task-drafts/{batch_b.id}/confirm", {"drafts": [{"index": 0}]}
        ).status_code
        == 404
    )
    assert (
        post_json(
            client_a, f"/api/v1/iris/task-drafts/{batch_b.id}/discard", {"index": 0}
        ).status_code
        == 404
    )


# ==============================================================================
# 11. SHARED RESOURCES & UNAUTHENTICATED ACCESS
# ==============================================================================
def test_shared_resources_and_unauthenticated_access(env):
    client_a = env["client_a"]
    client_b = env["client_b"]
    env["client_admin"]
    anon = env["anon"]

    # 1. Leaderboards readable by A and B
    assert client_a.get("/api/v1/leaderboards/kpi").status_code == 200
    assert client_b.get("/api/v1/leaderboards/kpi").status_code == 200
    assert client_a.get("/api/v1/leaderboards/productivity").status_code == 200
    assert client_b.get("/api/v1/leaderboards/productivity").status_code == 200

    # 2. Complaints list readable by employees
    assert client_a.get("/api/v1/complaints").status_code == 200
    assert client_b.get("/api/v1/complaints").status_code == 200

    # 3. Unauthenticated requests -> 401
    assert anon.get("/api/v1/me/tasks").status_code == 401
    assert anon.get("/api/v1/me/attendance").status_code == 401
    assert anon.get("/api/v1/me/salary").status_code == 401
    assert anon.get("/api/v1/admin/tasks").status_code == 401
    assert anon.get("/api/v1/admin/attendance").status_code == 401
    assert anon.get("/api/v1/leaderboards/kpi").status_code == 401
    assert anon.get("/api/v1/company/logo").status_code == 401

    # 4. Employee accessing any admin route -> 403
    assert client_a.get("/api/v1/admin/dashboard").status_code == 403
    assert client_a.get("/api/v1/admin/employees").status_code == 403
    assert client_a.get("/api/v1/admin/settings").status_code == 403
    assert client_a.get("/api/v1/admin/departments").status_code == 403
    assert client_a.get("/api/v1/admin/roles").status_code == 403
