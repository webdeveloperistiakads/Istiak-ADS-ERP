import io

import pytest
from django.core.management import call_command

from core.tenancy import tenant_context
from reports.models import PeriodReport
from tests.conftest import make_employee

pytestmark = pytest.mark.django_db


def run(day, **options):
    output = io.StringIO()
    call_command("auto_report_drafts", date=day, stdout=output, **options)
    return output.getvalue()


def test_calendar_gates_idempotency_and_active_only(company_a, company_b):
    active = make_employee(company_a, "IA-0001", "draft.active")
    inactive = make_employee(company_a, "IA-0002", "draft.inactive")
    inactive.user.is_active = False
    inactive.user.save()
    on_leave = make_employee(company_a, "IA-0003", "draft.leave")
    on_leave.status = "on_leave"
    on_leave.save()
    make_employee(company_b, "IA-9999", "draft.other")
    assert "0" in run("2026-11-17")
    assert "1" in run("2026-11-16", company=company_a.slug)
    assert "0" in run("2026-11-16", company=company_a.slug)
    with tenant_context(company_a):
        row = PeriodReport.objects.get(employee=active)
        assert row.kind == "weekly" and str(row.period_from) == "2026-11-09"
        assert row.status == "draft" and row.reviewed is False
        assert row.coverage["submitted"] == 0 and row.coverage["missingDates"]
        row.edited_summary = [{"id": "done", "heading": "Done", "lines": ["Keep my edit"]}]
        row.save()
    run("2026-11-16", company=company_a.slug)
    row.refresh_from_db()
    assert row.edited_summary[0]["lines"] == ["Keep my edit"]
    assert PeriodReport.all_companies.filter(company=company_b).count() == 0
    assert "1" in run("2026-11-01", company=company_a.slug)
    with tenant_context(company_a):
        monthly = PeriodReport.objects.get(kind="monthly")
        assert str(monthly.period_from) == "2026-10-01" and str(monthly.period_to) == "2026-10-31"


def test_monday_first_creates_both_periods_across_companies(company_a, company_b):
    make_employee(company_a, "IA-0001", "draft.a")
    make_employee(company_b, "IA-9999", "draft.b")
    assert "4" in run("2026-06-01")
    assert "0" in run("2026-06-01")
    assert PeriodReport.all_companies.count() == 4
