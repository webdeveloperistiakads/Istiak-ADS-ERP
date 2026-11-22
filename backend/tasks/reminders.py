"""Automated reminder watchdog for task deadlines and scheduled meetings.

Generates idempotent in-app notifications so employees never miss approaching
deadlines or scheduled meetings. Safe to run repeatedly (keys are scoped per date).
"""

import datetime as dt

from attendance.models import Meeting
from attendance.policy import business_today, business_tz
from core.models import Company
from core.tenancy import tenant_context
from notifications.services import notify
from people.models import Employee
from tasks.models import Task


def _time_str(instant: dt.datetime) -> str:
    return instant.astimezone(business_tz()).strftime("%H:%M")


def check_user_reminders(user) -> int:
    """Evaluate and dispatch today's approaching deadlines and meeting reminders for one user."""
    if not getattr(user, "company_id", None):
        return 0

    with tenant_context(user.company_id):
        employee = Employee.objects.filter(user=user).first()
        if not employee:
            return 0

        today = business_today()
        created_count = 0

        # 1. Open tasks due today or overdue
        open_tasks = Task.objects.filter(
            employee=employee,
            deleted_at__isnull=True,
            status__in=["pending", "in_progress"],
        )

        for task in open_tasks:
            if task.due_date == today:
                event_key = f"task-deadline-today:{task.public_id}:{today.isoformat()}"
                notify(
                    company_id=user.company_id,
                    event_key=event_key,
                    title=f"⏰ Task Due Today: {task.title}",
                    body=f"Reminder: '{task.title}' is scheduled for completion today ({today}).",
                    audience="employee",
                    users=[user],
                    related=("task", task.public_id),
                )
                created_count += 1
            elif task.due_date < today:
                event_key = f"task-overdue:{task.public_id}:{today.isoformat()}"
                notify(
                    company_id=user.company_id,
                    event_key=event_key,
                    title=f"⚠️ Overdue Task: {task.title}",
                    body=f"'{task.title}' was due on {task.due_date}. Please update its status.",
                    audience="employee",
                    users=[user],
                    related=("task", task.public_id),
                )
                created_count += 1

        # 2. Meetings scheduled for today
        today_meetings = Meeting.objects.filter(
            employee=employee,
            work_date=today,
        ).order_by("start_at")

        for meeting in today_meetings:
            event_key = f"meeting-reminder-today:{meeting.public_id}:{today.isoformat()}"
            notify(
                company_id=user.company_id,
                event_key=event_key,
                title=f"📅 Meeting Today: {meeting.title}",
                body=f"Reminder: Meeting '{meeting.title}' at {_time_str(meeting.start_at)}.",
                audience="employee",
                users=[user],
                related=("meeting", meeting.public_id),
            )
            created_count += 1

        return created_count


def check_all_company_reminders(company_id=None) -> int:
    """Company-wide check (or all active companies if company_id is None)."""
    companies = Company.objects.filter(pk=company_id) if company_id else Company.objects.all()
    total = 0

    for company in companies:
        with tenant_context(company.pk):
            employees = Employee.objects.filter(user__is_active=True).select_related("user")
            for emp in employees:
                total += check_user_reminders(emp.user)

    return total
