import datetime as dt
import io

import pytest
from django.core.management import call_command
from django.utils import timezone

from attendance.models import LeaveRequest
from core.tenancy import tenant_context
from kpi.models import KpiCandidate, KpiRule, PointEntry
from payroll.models import PayrollMonth
from reports import services
from reports.models import DailyReport, ReportTimeSnapshot
from tests.conftest import make_employee, signed_in
from tests.test_reports import attendance, draft, submit

pytestmark = pytest.mark.django_db


def rule(key, event, condition, direction):
    return KpiRule.objects.create(
        public_id=key,
        name=key,
        event=event,
        condition=condition,
        threshold=1,
        direction=direction,
        points=1,
        max_per_day=1,
        enabled=True,
    )


def test_missing_candidate_once_excludes_today_leave_off_and_finalized(reporting, company_b):
    company, _, employee = reporting
    foreign = make_employee(company_b, "IA-0001", "missing.foreign")
    own = signed_in(employee.user)
    for day in ("2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-10-05"):
        attendance(employee, day)
    attendance(foreign)
    assert submit(own, draft(own, date="2026-11-15").json()).status_code == 200
    with tenant_context(company):
        rule("R7", "report_missing", "report_missing", "deduct")
        LeaveRequest.objects.create(
            public_id="pl",
            employee=employee,
            from_date=dt.date(2026, 11, 14),
            to_date=dt.date(2026, 11, 14),
            status="approved",
            reason="PL",
            requested_at=timezone.now(),
        )
        PayrollMonth.objects.create(month="2026-10", status="finalized")
        made = services.queue_missing_reports(dt.date(2026, 11, 17))
        assert len(made) == 1
        assert made[0].event_date == dt.date(2026, 11, 16)
        assert made[0].proposed_points == -1 and made[0].status == "pending"
        assert services.queue_missing_reports(dt.date(2026, 11, 17)) == []
        assert PointEntry.objects.count() == 0
    with tenant_context(company_b):
        assert KpiCandidate.objects.count() == 0


def test_cron_queues_missing_and_no_rule_replay(reporting, monkeypatch):
    from kpi.management.commands import queue_kpi

    company, _, employee = reporting
    attendance(employee)
    monkeypatch.setattr(queue_kpi, "business_today", lambda: dt.date(2026, 11, 17))
    call_command("queue_kpi", company=company.slug, stdout=io.StringIO())  # persists no-match
    with tenant_context(company):
        rule("R7", "report_missing", "report_missing", "deduct")
    call_command("queue_kpi", company=company.slug, stdout=io.StringIO())
    with tenant_context(company):
        assert KpiCandidate.objects.count() == 0  # later rule edits don't replay evidence
        assert PointEntry.objects.count() == 0


def test_report_and_kpi_are_one_transaction(reporting, monkeypatch):
    company, _, employee = reporting
    own = signed_in(employee.user)
    value = draft(own, date="2026-11-17").json()

    def fail(**kwargs):
        raise RuntimeError("Evaluator failed")

    monkeypatch.setattr(services, "evaluate_event", fail)
    assert submit(own, value).status_code == 500
    with tenant_context(company):
        assert DailyReport.objects.get().status == "draft"
        assert ReportTimeSnapshot.objects.count() == 0
        assert PointEntry.objects.count() == 0
