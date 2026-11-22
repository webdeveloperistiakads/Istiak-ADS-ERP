import datetime as dt

import pytest

from assistant import tools
from assistant.intelligence import (
    heuristic_optimize_meeting,
    heuristic_optimize_task,
)
from attendance.models import Meeting
from attendance.policy import business_today, business_tz
from core.tenancy import tenant_context
from notifications.models import Notification, NotificationReceipt
from tasks.models import Task
from tasks.reminders import check_user_reminders
from tests.conftest import csrf_headers, make_employee, post, signed_in


def test_heuristic_optimize_task_urgent():
    res = heuristic_optimize_task(
        title="urgent fix header banner bug",
        note="clients are complaining on mobile",
        priority="medium",
        bucket="upcoming",
    )
    assert res["priority"] == "high"
    assert res["bucket"] == "today"
    assert res["suggestedDays"] == 0
    assert res["recommendedDue"] == business_today().isoformat()
    assert "urgent" in res["explanation"].lower()


def test_heuristic_optimize_task_client_detection():
    res = heuristic_optimize_task(
        title="create new facebook ads for client Apex",
        note="need carousel design and ad copy for upcoming seasonal campaign",
    )
    assert res["client"] == "Apex"
    assert "Apex" in res["explanation"]
    assert res["title"] == "Create new facebook ads for client Apex"


def test_heuristic_optimize_task_bangla():
    res = heuristic_optimize_task(
        title="আজকেই ক্লায়েন্টের ডিজাইন ডেলিভারি দিতে হবে জরুরি",
        note="লোগো এবং কালার প্যালেট তৈরি করতে হবে",
    )
    assert res["priority"] == "high"
    assert res["bucket"] == "today"
    assert res["suggestedDays"] == 0


def test_heuristic_optimize_meeting():
    res = heuristic_optimize_meeting(
        title="weekly sync on marketing campaign",
        note="review ad spend and roas. discuss upcoming video shoots.",
    )
    assert "Weekly sync on marketing campaign" in res["title"]
    assert "•" in res["note"]
    assert res["suggestedDurationMinutes"] in (15, 30, 45, 60)


@pytest.mark.django_db
def test_task_optimize_endpoint(company_a):
    with tenant_context(company_a.company_id):
        emp = make_employee(company_a, "IA-9001", "opt.task.user")
        cl = signed_in(emp.user)

        resp = post(
            cl,
            "/api/v1/assistant/tasks/optimize",
            data={
                "title": "urgent landing page redesign for client Grameenphone",
                "note": "need figma files ready by end of day",
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["priority"] == "high"
        assert data["client"] == "Grameenphone"
        assert "landing page redesign" in data["title"].lower()


@pytest.mark.django_db
def test_meeting_optimize_endpoint(company_a):
    with tenant_context(company_a.company_id):
        emp = make_employee(company_a, "IA-9002", "opt.meeting.user")
        cl = signed_in(emp.user)

        resp = post(
            cl,
            "/api/v1/assistant/meetings/optimize",
            data={
                "title": "client onboarding session",
                "note": "introduce team, review requirements, define deliverables",
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert "Client onboarding session" in data["title"]
        assert "•" in data["note"]
        assert data["suggestedDurationMinutes"] >= 15


@pytest.mark.django_db
def test_task_completed_congratulations_notification(company_a):
    with tenant_context(company_a.company_id):
        emp = make_employee(company_a, "IA-9003", "opt.done.user")
        cl = signed_in(emp.user)

        # Create task
        t_resp = post(
            cl,
            "/api/v1/me/tasks",
            data={
                "title": "Test Completion Task",
                "bucket": "today",
                "priority": "medium",
            },
        )
        assert t_resp.status_code == 201
        task_id = t_resp.json()["id"]

        # Mark as done
        cl.get("/api/v1/auth/csrf")
        s_resp = cl.patch(
            f"/api/v1/me/tasks/{task_id}/status",
            data={"status": "done"},
            content_type="application/json",
            **csrf_headers(cl),
        )
        assert s_resp.status_code == 200

        # Verify notification created
        notif = Notification.objects.filter(
            company=company_a,
            related_public_id=task_id,
        ).first()
        assert notif is not None
        assert "Completed" in notif.title
        assert "Test Completion Task" in notif.body

        # Check notification receipt
        receipt = NotificationReceipt.objects.filter(
            company=company_a,
            user=emp.user,
            notification=notif,
        ).first()
        assert receipt is not None


@pytest.mark.django_db
def test_reminder_watchdog(company_a):
    with tenant_context(company_a.company_id):
        emp = make_employee(company_a, "IA-9004", "opt.watchdog.user")
        today = business_today()

        # Create task due today
        task = Task.objects.create(
            public_id="task-test-due-today",
            company=company_a,
            employee=emp,
            created_by=emp.user,
            title="Immediate Deadline Task",
            priority="high",
            due_date=today,
            original_due=today,
            status="pending",
        )

        count = check_user_reminders(emp.user)
        assert count >= 1

        notif = Notification.objects.filter(
            company=company_a,
            event_key=f"task-deadline-today:{task.public_id}:{today.isoformat()}",
        ).first()
        assert notif is not None
        assert "Immediate Deadline Task" in notif.title


@pytest.mark.django_db
def test_meetings_tools_for_iris(company_a):
    with tenant_context(company_a.company_id):
        emp = make_employee(company_a, "IA-9005", "opt.tools.user")
        today = business_today()
        tz = business_tz()
        start = dt.datetime.combine(today, dt.time(11, 0), tzinfo=tz)
        end = dt.datetime.combine(today, dt.time(11, 30), tzinfo=tz)

        Meeting.objects.create(
            public_id="meeting-test-01",
            company=company_a,
            employee=emp,
            work_date=today,
            title="Strategic Marketing Sync",
            start_at=start,
            end_at=end,
            note="Reviewed Q4 deliverables",
        )

        # Test employee tool: my_meetings
        my_res = tools.my_meetings(
            emp.user, {"from_date": today.isoformat(), "to_date": today.isoformat()}
        )
        assert my_res["total"] == 1
        assert my_res["meetings"][0]["title"] == "Strategic Marketing Sync"

        # Test admin tool: meetings_list
        admin_emp = make_employee(company_a, "IA-9006", "opt.admin.user", role="admin")
        admin_res = tools.meetings_list(
            admin_emp.user, {"from_date": today.isoformat(), "to_date": today.isoformat()}
        )
        assert admin_res["total"] == 1
        assert admin_res["meetings"][0]["employee"] == emp.user.full_name
