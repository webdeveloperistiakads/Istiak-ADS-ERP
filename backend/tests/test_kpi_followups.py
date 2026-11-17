import datetime as dt
import io

import pytest
from django.core.management import call_command
from django.utils import timezone

from attendance.models import AttendanceRecord, LeaveRequest
from core.tenancy import tenant_context
from kpi.models import AutomaticEvent, KpiCandidate, KpiRule, PointEntry
from kpi.services import queue_late_checkin, queue_overdue_tasks
from tasks.models import Task

pytestmark = pytest.mark.django_db


def rule(key, event, condition, threshold=10):
    return KpiRule.objects.create(
        public_id=key,
        name=key,
        event=event,
        condition=condition,
        threshold=threshold,
        direction="deduct",
        points=1,
        max_per_day=3,
        enabled=True,
    )


@pytest.mark.parametrize("minute,expected", [(10, 0), (11, 1)])
def test_checkin_threshold_pending_only_and_stable(payroll, minute, expected):
    company, _, employee = payroll
    with tenant_context(company):
        late_rule = rule("late", "check_in", "late_minutes")
        record = AttendanceRecord.objects.create(
            employee=employee,
            work_date=dt.date(2026, 11, 16),
            status="on_time",
            check_in_at=dt.datetime(2026, 11, 16, 4, minute, tzinfo=dt.UTC),
        )
        assert len(queue_late_checkin(record)) == expected
        late_rule.threshold = 0
        late_rule.save()
        assert queue_late_checkin(record) == []
        assert AutomaticEvent.objects.count() == 1  # no-match evaluation also persists
        assert PointEntry.objects.count() == 0
        assert KpiCandidate.objects.filter(status="pending").count() == expected


@pytest.mark.parametrize("kind", ["paid", "off", "before_joining"])
def test_checkin_excludes_leave_off_and_prejoining(payroll, kind):
    company, _, employee = payroll
    day = dt.date(2026, 11, 16)
    with tenant_context(company):
        rule("late", "check_in", "late_minutes")
        if kind == "paid":
            LeaveRequest.objects.create(
                public_id="pl",
                employee=employee,
                from_date=day,
                to_date=day,
                reason="Paid leave",
                status="approved",
                requested_at=timezone.now(),
            )
        elif kind == "off":
            employee.weekly_off = ["mon"]
            employee.save()
        else:
            employee.joining_date = day + dt.timedelta(days=1)
            employee.save()
        record = AttendanceRecord.objects.create(
            employee=employee,
            work_date=day,
            status="on_time",
            check_in_at=dt.datetime(2026, 11, 16, 5, tzinfo=dt.UTC),
        )
        assert queue_late_checkin(record) == []
        assert PointEntry.objects.count() == 0


def test_overdue_original_deadline_once_and_completed_deleted_excluded(payroll):
    company, _, employee = payroll
    with tenant_context(company):
        rule("overdue", "task_overdue", "overdue_days", threshold=1)
        for key, status in [("open", "pending"), ("done", "done"), ("deleted", "blocked")]:
            Task.objects.create(
                public_id=key,
                employee=employee,
                created_by=employee.user,
                title=key,
                status=status,
                due_date=dt.date(2026, 12, 1),
                original_due=dt.date(2026, 11, 14),
                deleted_at=timezone.now() if key == "deleted" else None,
            )
        made = queue_overdue_tasks(dt.date(2026, 11, 17))
        assert len(made) == 1
        assert made[0].proposed_points == -3 and made[0].status == "pending"
        assert queue_overdue_tasks(dt.date(2026, 11, 18)) == []
        assert PointEntry.objects.count() == 0


def test_daily_command_company_scope_and_retries(payroll, company_b, monkeypatch):
    from kpi.management.commands import queue_kpi
    from tests.conftest import make_employee

    company, _, employee = payroll
    foreign = make_employee(company_b, "IA-0002", "outsider")
    monkeypatch.setattr(queue_kpi, "business_today", lambda: dt.date(2026, 11, 17))
    for emp in (employee, foreign):
        with tenant_context(emp.company):
            rule("late", "check_in", "late_minutes")
            AttendanceRecord.objects.create(
                employee=emp,
                work_date=dt.date(2026, 11, 16),
                status="on_time",
                check_in_at=dt.datetime(2026, 11, 16, 5, tzinfo=dt.UTC),
            )
    for _ in range(2):
        call_command("queue_kpi", company=company.slug, stdout=io.StringIO())
    with tenant_context(company):
        assert KpiCandidate.objects.count() == 1
        assert PointEntry.objects.count() == 0
    with tenant_context(company_b):
        assert KpiCandidate.objects.count() == 0
