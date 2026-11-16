"""B5: employee-owned tasks and the read-only admin view."""

import datetime as dt
import io
import json

import pytest
from django.core.management import call_command

from accounts.models import User
from attendance.policy import business_today
from core.models import Company
from people.models import Employee
from tasks.models import Task, TaskEvent
from tests.conftest import csrf_client, csrf_headers, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def demo(settings):
    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    settings.DEBUG = False


@pytest.fixture
def sadia():
    return signed_in(User.objects.get(username="sadia.karim"))


@pytest.fixture
def rahim():
    return signed_in(User.objects.get(username="rahim.uddin"))


@pytest.fixture
def other_company():
    company = Company.objects.create(name="Other Co", slug="other-co")
    admin = make_user(company, "other.admin", role="admin")
    emp = make_employee(company, "IA-5001", "outsider.one")
    Task.all_companies.create(
        company=company,
        public_id="task-foreign",
        employee=emp,
        created_by=emp.user,
        title="Foreign",
        due_date=dt.date(2026, 11, 20),
        original_due=dt.date(2026, 11, 20),
    )
    return company, admin, emp


def send(client, method, url, data=None):
    client.get("/api/v1/auth/csrf")
    return client.generic(
        method, url, json.dumps(data or {}), content_type="application/json", **csrf_headers(client)
    )


def future(days=3):
    return (business_today() + dt.timedelta(days=days)).isoformat()


def create(http, **overrides):
    body = {"title": "Draft report", "priority": "medium", "bucket": "upcoming", "due": future()}
    body.update(overrides)
    return post(http, "/api/v1/me/tasks", body)


# --- access ---

EMPLOYEE_CALLS = [
    ("GET", "/api/v1/me/tasks"),
    ("POST", "/api/v1/me/tasks"),
    ("PATCH", "/api/v1/me/tasks/TASK-1"),
    ("DELETE", "/api/v1/me/tasks/TASK-1"),
    ("PATCH", "/api/v1/me/tasks/TASK-1/date"),
    ("PATCH", "/api/v1/me/tasks/TASK-1/status"),
]


@pytest.mark.parametrize(("method", "url"), [*EMPLOYEE_CALLS, ("GET", "/api/v1/admin/tasks")])
def test_signed_out_401(method, url):
    assert_error(send(csrf_client(), method, url), 401, "unauthenticated")


@pytest.mark.parametrize(("method", "url"), EMPLOYEE_CALLS)
def test_admin_writes_and_employee_routes_are_403(sadia, method, url):
    assert_error(send(sadia, method, url, {"status": "done"}), 403, "forbidden")
    assert Task.all_companies.get(public_id="TASK-1").status == "pending"


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_admin_task_endpoints_are_read_only(sadia, method):
    assert_error(send(sadia, method, "/api/v1/admin/tasks", {"title": "x"}), 403, "forbidden")
    assert_error(
        send(sadia, method, "/api/v1/admin/tasks/TASK-1", {"status": "done"}), 403, "forbidden"
    )


def test_employee_cannot_use_admin_list(rahim):
    assert_error(rahim.get("/api/v1/admin/tasks"), 403, "forbidden")


@pytest.mark.parametrize(
    ("method", "suffix", "body"),
    [
        ("PATCH", "", {"title": "Mine now"}),
        ("DELETE", "", None),
        ("PATCH", "/date", {"due": "2099-01-01"}),
        ("PATCH", "/status", {"status": "done"}),
    ],
)
def test_employee_cannot_touch_others_tasks(rahim, other_company, method, suffix, body):
    # TASK-2 belongs to IA-1007; task-foreign to another company. Both look missing.
    for task_id in ("TASK-2", "task-foreign", "TASK-999"):
        assert_error(
            send(rahim, method, f"/api/v1/me/tasks/{task_id}{suffix}", body), 404, "not_found"
        )
    assert Task.all_companies.get(public_id="TASK-2").title == "Booking page bug fixes"


# --- employee tasks ---


def test_my_tasks_only_own(rahim):
    rows = rahim.get("/api/v1/me/tasks").json()
    assert len(rows) == 8 and {r["employeeId"] for r in rows} == {"IA-1024"}
    pixel = next(r for r in rows if r["title"] == "Pixel event check")
    assert pixel["note"] == "Waiting for website admin access" and pixel["dueTime"] == "18:00"
    assert pixel["assignedBy"] == "Farhana Akter"
    carousel = next(r for r in rows if r["title"] == "Carousel ad copy")
    assert carousel["completed"] == "2026-11-08"


def test_create_today_task_uses_server_date(rahim):
    response = create(rahim, bucket="today", due="1999-01-01")
    assert response.status_code == 201
    body = response.json()
    today = business_today().isoformat()
    assert body["due"] == today and body["originalDue"] == today
    assert body["status"] == "pending" and body["createdBy"] == "IA-1024"
    assert body["createdAt"].endswith("Z")
    assert TaskEvent.all_companies.filter(task__public_id=body["id"], event_type="created").exists()


def test_create_upcoming_task(rahim):
    body = create(rahim, title="  Audit pixels  ", client="Nodi Fashion", note="Check all").json()
    assert (
        body["title"] == "Audit pixels" and body["due"] == future() and body["note"] == "Check all"
    )


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"due": None}, "due"),
        ({"due": business_today().isoformat()}, "due"),  # upcoming must be after today
        ({"due": "2026-02-30"}, "due"),
        ({"title": ""}, "title"),
        ({"title": "x" * 151}, "title"),
        ({"client": "x" * 81}, "client"),
        ({"note": "x" * 1001}, "note"),
        ({"priority": "urgent"}, "priority"),
        ({"bucket": "someday"}, "bucket"),
        ({"employeeId": "IA-1001"}, "employeeId"),
    ],
)
def test_create_validation(rahim, overrides, field):
    assert field in assert_error(create(rahim, **overrides), 422, "validation")["errors"]


def test_edit_own_task(rahim):
    task = create(rahim).json()
    edited = send(
        rahim, "PATCH", f"/api/v1/me/tasks/{task['id']}", {"title": "Final", "priority": "high"}
    )
    assert edited.json()["title"] == "Final" and edited.json()["priority"] == "high"
    bad = send(rahim, "PATCH", f"/api/v1/me/tasks/{task['id']}", {"status": "done"})
    assert "status" in assert_error(bad, 422, "validation")["errors"]


def test_reschedule_keeps_original_due(rahim):
    task = create(rahim).json()
    moved = send(rahim, "PATCH", f"/api/v1/me/tasks/{task['id']}/date", {"due": future(10)}).json()
    assert moved["due"] == future(10) and moved["originalDue"] == future()
    today = send(
        rahim, "PATCH", f"/api/v1/me/tasks/{task['id']}/date", {"due": business_today().isoformat()}
    )
    assert today.status_code == 200
    past = send(rahim, "PATCH", f"/api/v1/me/tasks/{task['id']}/date", {"due": "2020-01-01"})
    assert "due" in assert_error(past, 422, "validation")["errors"]


def test_done_task_cannot_be_rescheduled(rahim):
    response = send(rahim, "PATCH", "/api/v1/me/tasks/TASK-7/date", {"due": future()})  # done
    assert_error(response, 409, "conflict")


def test_status_reopen_keeps_one_first_completion(rahim):
    task = create(rahim).json()
    url = f"/api/v1/me/tasks/{task['id']}/status"
    done = send(rahim, "PATCH", url, {"status": "done"}).json()
    assert done["completed"] == business_today().isoformat()
    reopened = send(rahim, "PATCH", url, {"status": "in_progress"}).json()
    assert "completed" not in reopened
    send(rahim, "PATCH", url, {"status": "done"})
    events = TaskEvent.all_companies.filter(task__public_id=task["id"])
    assert events.filter(event_type="first_completed").count() == 1
    assert events.filter(event_type="status").count() == 3
    assert_error(send(rahim, "PATCH", url, {"status": "finished"}), 422, "validation")


def test_delete_hides_task_and_keeps_history(rahim, sadia):
    task = create(rahim).json()
    assert send(rahim, "DELETE", f"/api/v1/me/tasks/{task['id']}").status_code == 204
    assert task["id"] not in {r["id"] for r in rahim.get("/api/v1/me/tasks").json()}
    assert task["id"] not in {r["id"] for r in sadia.get("/api/v1/admin/tasks").json()}
    assert_error(send(rahim, "DELETE", f"/api/v1/me/tasks/{task['id']}"), 404, "not_found")
    assert TaskEvent.all_companies.filter(task__public_id=task["id"], event_type="deleted").exists()


# --- admin read-only list ---


def test_admin_sees_everyones_tasks_with_filters(sadia):
    def ids(query=""):
        return {r["id"] for r in sadia.get(f"/api/v1/admin/tasks?{query}").json()}

    assert len(ids()) == 38
    assert len(ids("employeeId=IA-1024")) == 8
    assert len(ids("status=blocked")) == 4
    assert ids("search=pixel") == {"TASK-10"}
    assert all(r["status"] != "done" for r in sadia.get("/api/v1/admin/tasks?overdue=true").json())
    design = sadia.get("/api/v1/admin/tasks?departmentId=graphic-design").json()
    designers = set(
        Employee.all_companies.filter(department__public_id="graphic-design").values_list(
            "employee_code", flat=True
        )
    )
    assert design and {r["employeeId"] for r in design} <= designers
    ranged = sadia.get("/api/v1/admin/tasks?from=2026-11-14&to=2026-11-15").json()
    assert ranged and all("2026-11-14" <= r["due"] <= "2026-11-15" for r in ranged)
    assert_error(sadia.get("/api/v1/admin/tasks?status=nope"), 422, "validation")
    assert_error(sadia.get("/api/v1/admin/tasks?from=2026-13-01"), 422, "validation")


def test_admin_detail_and_two_company_isolation(sadia, other_company):
    _, admin, _ = other_company
    assert sadia.get("/api/v1/admin/tasks/TASK-1").json()["title"] == "Retargeting audience setup"
    assert_error(sadia.get("/api/v1/admin/tasks/task-foreign"), 404, "not_found")
    assert "task-foreign" not in {r["id"] for r in sadia.get("/api/v1/admin/tasks").json()}
    assert [r["id"] for r in signed_in(admin).get("/api/v1/admin/tasks").json()] == ["task-foreign"]
