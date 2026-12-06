"""Tests for Istiak AI AI Task Creation (Text + Voice), Section 10.

Covers:
1. Employee creating task for another employee -> refused / 403
2. Admin assigns task to 2 employees -> 2 tasks, 2 notifications, pending_activation
3. Self-created task -> not_started, no notification to self
4. Confirm is idempotent -> no duplicate rows
5. compute_due_at: inside hours, crossing end, off days, leave days, outside hours
6. Start Working sets started_at and due_at; second call -> 409; only assignee can start
7. Decline: requires reason + face-to-face; self task -> 409; admin can decline; party notified
8. Invalid LLM JSON -> graceful message, no exception
9. Existing Istiak AI summarize behavior still works (regression test)
"""

import datetime as dt
import json
from zoneinfo import ZoneInfo

import pytest

from assistant.intent import detect_intent
from core.tenancy import tenant_context
from notifications.models import Notification
from people.models import Department, Employee, JobRole
from tasks.due import compute_due_at
from tasks.models import IrisTaskDraft, Task
from tests.conftest import csrf_headers, make_employee, make_user, signed_in

DHAKA = ZoneInfo("Asia/Dhaka")


@pytest.fixture(autouse=True)
def company_tenant_context(company_a):
    with tenant_context(company_a):
        yield


def make_test_employee(company, code, username, full_name=None):
    emp = make_employee(company, code, username)
    if full_name:
        emp.user.full_name = full_name
        emp.user.save(update_fields=["full_name"])
    return emp


def patch_llm(monkeypatch, client):
    monkeypatch.setattr("ai.client.get_client", lambda *a, **k: client)
    monkeypatch.setattr("ai.providers.chat_clients", lambda *a, **k: [client])
    monkeypatch.setattr("assistant.intent.get_client", lambda *a, **k: client)
    monkeypatch.setattr("assistant.services.get_client", lambda *a, **k: client)


pytestmark = pytest.mark.django_db

DHAKA = ZoneInfo("Asia/Dhaka")


def call(client, method, path, data=None):
    if method == "GET":
        return client.get(path)
    client.get("/api/v1/auth/csrf")
    return client.generic(
        method,
        path,
        json.dumps(data or {}),
        content_type="application/json",
        **csrf_headers(client),
    )


def stream_events(response):
    events = []
    for raw in response.streaming_content:
        for line in raw.decode("utf-8").splitlines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    return events


class FakeExtractionClient:
    def __init__(self, tasks_json="", error=False):
        self.tasks_json = tasks_json
        self.error = error

    def complete_streamed(self, system: str, user: str, *, json_output=False) -> str:
        return self.complete(system, user, json_output=json_output)

    def complete(self, system: str, user: str, *, json_output=False) -> str:
        if self.error:
            raise RuntimeError("LLM failure")
        if "intent classifier" in system:
            return "task_create"
        return self.tasks_json

    def stream_chat(self, messages, tools=None):
        yield ("content", "Existing summarize answer.")


# --- 1. Employee creating task for another employee -> refused / 403 ---
def test_employee_creating_task_for_other_refused_and_403(company_a, monkeypatch):
    people = [
        make_test_employee(company_a, f"IA-100{i}", f"user{i}", full_name=f"User {i}")
        for i in range(2)
    ]
    emp_user = people[0].user
    emp_client = signed_in(emp_user)

    # 1a. In extraction: mentioning User 1 results in refused item
    fake_tasks = json.dumps(
        {
            "tasks": [
                {
                    "original_text": "Give this to User 1: Design logo",
                    "improved_title": "Design logo for client",
                    "improved_description": "Create a vector logo.",
                    "mentions": ["User 1"],
                    "effort_hours": 3.0,
                    "priority": "medium",
                }
            ]
        }
    )
    patch_llm(monkeypatch, FakeExtractionClient(fake_tasks))

    resp = call(
        emp_client, "POST", "/api/v1/assistant/chat", {"message": "task: give this to User 1"}
    )
    events = stream_events(resp)
    payload_events = [e for e in events if "delta" in e and '{"type": "task_drafts"' in e["delta"]]
    assert len(payload_events) > 0
    payload = json.loads(payload_events[0]["delta"])
    assert len(payload["refused"]) == 1
    assert "You can only create tasks for yourself" in payload["refused"][0]["reason"]
    assert len(payload["drafts"]) == 0

    # 1b. Directly trying to confirm with another employee's ID returns 403
    draft_batch = IrisTaskDraft.objects.create(
        company=company_a,
        user=emp_user,
        payload=[
            {
                "index": 0,
                "improved_title": "Hack",
                "improved_description": "Attempt",
                "estimated_minutes": 120,
                "priority": "medium",
                "assignees": [{"id": people[1].id}],
                "status": "open",
            }
        ],
        expires_at=dt.datetime.now(DHAKA) + dt.timedelta(hours=24),
    )
    confirm_resp = call(
        emp_client,
        "POST",
        f"/api/v1/iris/task-drafts/{draft_batch.id}/confirm",
        {"drafts": [{"index": 0, "title": "Hack", "assignee_ids": [people[1].id]}]},
    )
    assert confirm_resp.status_code == 403


# --- 2. Admin assigns task to 2 employees -> 2 tasks, 2 notifications, pending_activation ---
def test_admin_assigns_task_to_2_employees(company_a):
    admin = make_user(company_a, "admin.test", role="admin")
    emp1 = make_test_employee(company_a, "IA-1010", "karim.a", full_name="Karim Ahmed")
    emp2 = make_test_employee(company_a, "IA-1011", "rahim.u", full_name="Rahim Uddin")

    admin_client = signed_in(admin)

    draft_batch = IrisTaskDraft.objects.create(
        company=company_a,
        user=admin,
        payload=[
            {
                "index": 0,
                "original_text": "Build Freya backend",
                "improved_title": "Build Freya backend structure",
                "improved_description": "Implement the core database and API endpoints.",
                "priority": "high",
                "estimated_minutes": 240,
                "estimate_reason": "~4h of work",
                "assignees": [{"id": emp1.id}, {"id": emp2.id}],
                "status": "open",
            }
        ],
        expires_at=dt.datetime.now(DHAKA) + dt.timedelta(hours=24),
    )

    resp = call(
        admin_client,
        "POST",
        f"/api/v1/iris/task-drafts/{draft_batch.id}/confirm",
        {
            "drafts": [
                {
                    "index": 0,
                    "title": "Build Freya backend structure",
                    "description": "Implement the core database and API endpoints.",
                    "estimated_minutes": 240,
                    "priority": "high",
                    "assignee_ids": [emp1.id, emp2.id],
                }
            ]
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert len(data["tasks"]) == 2

    created_tasks = Task.objects.filter(company=company_a, source="iris")
    assert created_tasks.count() == 2
    for t in created_tasks:
        assert t.status == "pending_activation"
        assert t.estimated_minutes == 240
        assert t.priority == "high"

    # Both employees received notifications
    notifs = Notification.objects.filter(company=company_a, audience="employee")
    assert notifs.count() == 2
    for n in notifs:
        assert "New task from" in n.body or "New task" in n.title


# --- 3. Self-created task -> not_started, no notification to self ---
def test_self_created_task_not_started_no_notification(company_a):
    emp = make_test_employee(company_a, "IA-1012", "self.user", full_name="Self User")
    client = signed_in(emp.user)

    draft_batch = IrisTaskDraft.objects.create(
        company=company_a,
        user=emp.user,
        payload=[
            {
                "index": 0,
                "original_text": "Write reports",
                "improved_title": "Write weekly client report",
                "improved_description": "Compile statistics and deliver PDF.",
                "priority": "medium",
                "estimated_minutes": 180,
                "estimate_reason": "~3h of work",
                "assignees": [{"id": emp.id}],
                "status": "open",
            }
        ],
        expires_at=dt.datetime.now(DHAKA) + dt.timedelta(hours=24),
    )

    resp = call(
        client,
        "POST",
        f"/api/v1/iris/task-drafts/{draft_batch.id}/confirm",
        {
            "drafts": [
                {
                    "index": 0,
                    "title": "Write weekly client report",
                    "description": "Compile statistics and deliver PDF.",
                    "estimated_minutes": 180,
                    "priority": "medium",
                    "assignee_ids": [emp.id],
                }
            ]
        },
    )
    assert resp.status_code == 200
    task = Task.objects.get(company=company_a, source="iris")
    assert task.status == "not_started"
    assert task.employee == emp
    assert task.created_by == emp.user

    # No notification sent to self
    assert Notification.objects.filter(company=company_a).count() == 0


# --- 4. Confirm is idempotent ---
def test_confirm_is_idempotent(company_a):
    emp = make_test_employee(company_a, "IA-1013", "idem.user", full_name="Idem User")
    client = signed_in(emp.user)

    draft_batch = IrisTaskDraft.objects.create(
        company=company_a,
        user=emp.user,
        payload=[
            {
                "index": 0,
                "original_text": "Task A",
                "improved_title": "Task A",
                "improved_description": "Do Task A",
                "priority": "low",
                "estimated_minutes": 60,
                "assignees": [{"id": emp.id}],
                "status": "open",
            }
        ],
        expires_at=dt.datetime.now(DHAKA) + dt.timedelta(hours=24),
    )

    body = {
        "drafts": [
            {
                "index": 0,
                "title": "Task A",
                "description": "Do Task A",
                "estimated_minutes": 60,
                "priority": "low",
                "assignee_ids": [emp.id],
            }
        ]
    }

    resp1 = call(client, "POST", f"/api/v1/iris/task-drafts/{draft_batch.id}/confirm", body)
    assert resp1.status_code == 200
    tasks1 = resp1.json()["tasks"]
    assert len(tasks1) == 1
    first_task_id = tasks1[0]["id"]

    # Confirm again
    resp2 = call(client, "POST", f"/api/v1/iris/task-drafts/{draft_batch.id}/confirm", body)
    assert resp2.status_code == 200
    tasks2 = resp2.json()["tasks"]
    assert len(tasks2) == 1
    assert tasks2[0]["id"] == first_task_id

    # Exactly 1 Task row created in DB
    assert Task.objects.filter(company=company_a).count() == 1


# --- 5. compute_due_at unit test ---
def test_compute_due_at(company_a):
    # Setup employee with 10:00 to 18:00 (8h), weekly_off = ["fri", "sat"]
    dept = Department.objects.create(
        company=company_a, public_id="dept-design", name="Design", normalized_name="design"
    )
    role = JobRole.objects.create(
        company=company_a,
        public_id="role-designer",
        name="Designer",
        normalized_name="designer",
        department=dept,
    )
    user = make_user(company_a, "due.emp", role="employee")
    user.full_name = "Due Emp"
    user.save(update_fields=["full_name"])
    emp = Employee.objects.create(
        company=company_a,
        user=user,
        employee_code="IA-1014",
        department=dept,
        job_role=role,
        joining_date=dt.date(2026, 1, 1),
        base_salary=50000,
        office_start=dt.time(10, 0),
        office_end=dt.time(18, 0),
        working_hours=8.0,
        weekly_off=["fri", "sat"],
    )

    # 5a: inside office hours (Sunday 2026-11-22 11:00, 120 mins -> Sunday 13:00)
    sun_11am = dt.datetime(2026, 11, 22, 11, 0, tzinfo=DHAKA)
    due_5a = compute_due_at(emp, sun_11am, 120)
    assert due_5a == dt.datetime(2026, 11, 22, 13, 0, tzinfo=DHAKA)

    # 5b: crossing office end (Sunday 17:00, 120m -> 60m to 18:00, 60m Mon -> Mon 11:00)
    sun_5pm = dt.datetime(2026, 11, 22, 17, 0, tzinfo=DHAKA)
    due_5b = compute_due_at(emp, sun_5pm, 120)
    assert due_5b == dt.datetime(2026, 11, 23, 11, 0, tzinfo=DHAKA)

    # 5c: skips off days and leave days:
    # Thursday 2026-11-26 17:00, 120 mins.
    # Fri (27) & Sat (28) are weekly off!
    # Let's also add approved leave for Sunday 2026-11-29!
    from attendance.models import LeaveRequest

    LeaveRequest.all_companies.create(
        company=company_a,
        public_id="leave-test-due",
        employee=emp,
        from_date=dt.date(2026, 11, 29),
        to_date=dt.date(2026, 11, 29),
        status="approved",
        reason="Medical",
        requested_at=dt.datetime.now(DHAKA),
    )
    thu_5pm = dt.datetime(2026, 11, 26, 17, 0, tzinfo=DHAKA)
    due_5c = compute_due_at(emp, thu_5pm, 120)
    # 60m on Thu -> left 60m. Fri/Sat off, Sun leave -> resumes Monday 2026-11-30 at 10:00 -> 11:00!
    assert due_5c == dt.datetime(2026, 11, 30, 11, 0, tzinfo=DHAKA)

    # 5d: start outside hours
    # Start before office start: 08:30 on Monday 2026-11-23 -> begins at 10:00 -> 12:00 for 120m
    mon_830am = dt.datetime(2026, 11, 23, 8, 30, tzinfo=DHAKA)
    due_5d_early = compute_due_at(emp, mon_830am, 120)
    assert due_5d_early == dt.datetime(2026, 11, 23, 12, 0, tzinfo=DHAKA)

    # Start after office end: 19:00 on Monday 2026-11-23 -> begins at 10:00 Tue -> 12:00 for 120m
    mon_7pm = dt.datetime(2026, 11, 23, 19, 0, tzinfo=DHAKA)
    due_5d_late = compute_due_at(emp, mon_7pm, 120)
    assert due_5d_late == dt.datetime(2026, 11, 24, 12, 0, tzinfo=DHAKA)


# --- 6. Start Working sets started_at and due_at; second call -> 409; only assignee can start ---
def test_start_working_flow_and_permissions(company_a):
    admin = make_user(company_a, "admin.start", role="admin")
    emp = make_test_employee(company_a, "IA-1015", "work.emp", full_name="Work Emp")
    other_emp = make_test_employee(company_a, "IA-1016", "other.work", full_name="Other Work")

    task = Task.objects.create(
        company=company_a,
        public_id="tk-start-test",
        employee=emp,
        created_by=admin,
        title="Start me",
        status="pending_activation",
        estimated_minutes=120,
    )

    # 6a: Other employee cannot start -> 403
    other_client = signed_in(other_emp.user)
    r_403 = call(other_client, "POST", f"/api/tasks/{task.public_id}/start")
    assert r_403.status_code == 403

    # 6b: Assignee starts -> 200, sets started_at and due_at
    emp_client = signed_in(emp.user)
    r_start = call(emp_client, "POST", f"/api/tasks/{task.public_id}/start")
    assert r_start.status_code == 200
    data = r_start.json()
    assert data["status"] == "in_progress"
    assert data["startedAt"] is not None
    assert data["dueAt"] is not None

    task.refresh_from_db()
    assert task.status == "in_progress"
    assert task.started_at is not None
    assert task.due_at is not None
    initial_due_at = task.due_at

    # Admin received notification that employee started
    notif = Notification.objects.filter(
        company=company_a, event_key=f"task-started:{task.public_id}"
    ).first()
    assert notif is not None
    assert "started Start me" in notif.body

    # 6c: Second call -> 409, due_at unchanged
    r_second = call(emp_client, "POST", f"/api/tasks/{task.public_id}/start")
    assert r_second.status_code == 409
    task.refresh_from_db()
    assert task.due_at == initial_due_at


# --- 7. Decline: requires reason + f2f; self task -> 409; admin can decline; party notified ---
def test_decline_task_rules(company_a):
    admin = make_user(company_a, "admin.dec", role="admin")
    emp = make_test_employee(company_a, "IA-1017", "dec.emp", full_name="Dec Emp")

    assigned_task = Task.objects.create(
        company=company_a,
        public_id="tk-dec-assigned",
        employee=emp,
        created_by=admin,
        title="Assigned Task",
        status="pending_activation",
        estimated_minutes=120,
    )
    self_task = Task.objects.create(
        company=company_a,
        public_id="tk-dec-self",
        employee=emp,
        created_by=emp.user,
        title="Self Task",
        status="not_started",
        estimated_minutes=120,
    )

    emp_client = signed_in(emp.user)
    admin_client = signed_in(admin)

    # 7a: Missing reason or face_to_face_confirmed -> 422
    r_no_f2f = call(
        emp_client, "POST", f"/api/tasks/{assigned_task.public_id}/decline", {"reason": "Short"}
    )
    assert r_no_f2f.status_code == 422

    r_f2f_false = call(
        emp_client,
        "POST",
        f"/api/tasks/{assigned_task.public_id}/decline",
        {"reason": "Valid reason with enough length", "face_to_face_confirmed": False},
    )
    assert r_f2f_false.status_code == 422

    # 7b: Self task decline -> 409
    r_self = call(
        emp_client,
        "POST",
        f"/api/tasks/{self_task.public_id}/decline",
        {"reason": "I cannot do this task anymore", "face_to_face_confirmed": True},
    )
    assert r_self.status_code == 409
    assert "Self-created tasks can't be declined" in r_self.json()["message"]

    # 7c: Employee declines assigned task -> 200, admin notified
    r_dec_emp = call(
        emp_client,
        "POST",
        f"/api/tasks/{assigned_task.public_id}/decline",
        {"reason": "Discussed with admin, budget was cut.", "face_to_face_confirmed": True},
    )
    assert r_dec_emp.status_code == 200
    assigned_task.refresh_from_db()
    assert assigned_task.status == "declined"
    assert assigned_task.decline_reason == "Discussed with admin, budget was cut."
    assert assigned_task.face_to_face_confirmed is True

    # Creator (admin) notified
    admin_notif = Notification.objects.filter(
        company=company_a, event_key=f"task-declined:{assigned_task.public_id}"
    ).first()
    assert admin_notif is not None
    assert "declined Assigned Task" in admin_notif.body

    # 7d: Admin declines another assigned task -> employee notified
    task_for_admin_dec = Task.objects.create(
        company=company_a,
        public_id="tk-dec-by-admin",
        employee=emp,
        created_by=admin,
        title="Admin Will Decline",
        status="in_progress",
        estimated_minutes=180,
    )
    r_dec_admin = call(
        admin_client,
        "POST",
        f"/api/tasks/{task_for_admin_dec.public_id}/decline",
        {"reason": "Project cancelled after discussion.", "face_to_face_confirmed": True},
    )
    assert r_dec_admin.status_code == 200
    task_for_admin_dec.refresh_from_db()
    assert task_for_admin_dec.status == "declined"
    assert task_for_admin_dec.declined_by == admin

    emp_notif = Notification.objects.filter(
        company=company_a, event_key=f"task-declined:{task_for_admin_dec.public_id}"
    ).first()
    assert emp_notif is not None
    assert "marked Admin Will Decline as declined" in emp_notif.body


# --- 8. Invalid LLM JSON -> graceful message, no exception ---
def test_invalid_llm_json_graceful(company_a, monkeypatch):
    admin = make_user(company_a, "admin.invalid", role="admin")
    client = signed_in(admin)

    # Return garbage non-JSON string
    patch_llm(monkeypatch, FakeExtractionClient("This is definitely not json!"))

    resp = call(
        client, "POST", "/api/v1/assistant/chat", {"message": "tasks: 1. Do something 2. Another"}
    )
    assert resp.status_code == 200
    events = stream_events(resp)
    deltas = [e["delta"] for e in events if "delta" in e]
    full_text = "".join(deltas)
    assert (
        "I couldn't understand those tasks. Please rephrase or list them one per line." in full_text
    )


# --- 9. Regression test: Existing Istiak AI summarize behavior still works ---
def test_existing_iris_summarize_still_works(company_a, monkeypatch):
    emp = make_test_employee(company_a, "IA-1018", "summarize.emp", full_name="Summarize Emp")
    client = signed_in(emp.user)

    patch_llm(monkeypatch, FakeExtractionClient())

    # A general question or summarize question
    assert detect_intent("What are my open tasks?") == "other"
    assert detect_intent("Summarize today's attendance") == "other"

    resp = call(
        client, "POST", "/api/v1/assistant/chat", {"message": "Summarize today's attendance"}
    )
    assert resp.status_code == 200
    events = stream_events(resp)
    deltas = [e["delta"] for e in events if "delta" in e]
    full_text = "".join(deltas)
    assert "Existing summarize answer." in full_text


def test_confirm_drafts_accepts_employee_code_and_sets_assigned_by(company_a):
    from django.utils import timezone

    admin = make_user(company_a, "admin.code", role="admin")
    emp = make_test_employee(company_a, "IA-1099", "code.emp", full_name="Code Emp")

    batch = IrisTaskDraft.objects.create(
        company=company_a,
        user=admin,
        payload=[
            {
                "index": 0,
                "original_text": "Deploy staging",
                "improved_title": "Deploy staging",
                "improved_description": "Push build",
                "priority": "medium",
                "estimated_minutes": 120,
                "estimate_reason": "~2h of work · 0 open tasks",
                "assignees": [],
                "status": "open",
            }
        ],
        status=IrisTaskDraft.Status.OPEN,
        expires_at=timezone.now() + dt.timedelta(hours=24),
    )

    admin_client = signed_in(admin)
    resp = call(
        admin_client,
        "POST",
        f"/api/v1/iris/task-drafts/{batch.id}/confirm",
        {
            "drafts": [
                {
                    "index": 0,
                    "title": "Deploy staging",
                    "description": "Push build",
                    "estimated_minutes": 120,
                    "priority": "medium",
                    "assignee_ids": ["IA-1099"],
                }
            ]
        },
    )
    assert resp.status_code == 200
    tasks = resp.json()["tasks"]
    assert len(tasks) == 1
    assert tasks[0]["employeeId"] == "IA-1099"
    assert tasks[0]["assignedBy"] == admin.full_name
    assert tasks[0]["isSelfCreated"] is False
    assert emp.user.full_name == "Code Emp"


def test_extract_single_object_and_string_mentions_and_dashboards_null_due(
    company_a, monkeypatch
):
    from core.tenancy import tenant_context
    from dashboards.services import admin_dashboard, my_data

    emp = make_test_employee(company_a, "IA-1098", "dash.emp", full_name="Dash Emp")
    admin = make_user(company_a, "dash.admin", role="admin")

    # Single-object LLM JSON with string mentions (common with small local models)
    patch_llm(
        monkeypatch,
        FakeExtractionClient(
            json.dumps(
                {
                    "improved_title": "Review Weekly Report",
                    "improved_description": "Check metrics.",
                    "mentions": "dash.admin",
                    "effort_hours": 2,
                    "priority": "medium",
                }
            )
        ),
    )

    emp_client = signed_in(emp.user)
    resp = call(
        emp_client,
        "POST",
        "/api/v1/assistant/chat",
        {"message": "Create a task for dash.admin: review weekly report"},
    )
    assert resp.status_code == 200
    events = stream_events(resp)
    payload = json.loads("".join(e["delta"] for e in events if "delta" in e))
    assert payload["drafts"] == []
    assert len(payload["refused"]) == 1
    assert "only create tasks for yourself" in payload["refused"][0]["reason"].lower()

    # Dashboard services handle unstarted/declined Istiak AI tasks where due_date is None
    with tenant_context(company_a):
        Task.objects.create(
            company=company_a,
            public_id="tk-null-due-1",
            employee=emp,
            created_by=admin,
            title="Waiting Task",
            status="pending_activation",
            due_date=None,
            estimated_minutes=120,
        )
        Task.objects.create(
            company=company_a,
            public_id="tk-null-due-2",
            employee=emp,
            created_by=admin,
            title="Declined Task",
            status="declined",
            due_date=None,
            estimated_minutes=120,
        )
        dash = admin_dashboard()
        assert any(t["id"] == "tk-null-due-1" and t["due"] == "" for t in dash["tasks"])
        assert all(t["id"] != "tk-null-due-2" for t in dash["tasks"])
        assert dash["taskTotals"]["overdue"] == 0
        mine = my_data(emp.user)
        assert any(t["id"] == "tk-null-due-1" for t in mine["tasks"])
