import io

import pytest
from django.core.management import call_command

from accounts.models import User
from attendance.models import BreakEntry, Meeting
from core.models import Company
from core.tenancy import tenant_context
from reports.dto import report_dto
from reports.models import DailyReport, PeriodReport, ReportTimeSnapshot
from tests.conftest import signed_in

pytestmark = pytest.mark.django_db


def test_demo_matches_frontend_daily_reports_and_meeting_zone(settings):
    settings.DEBUG = True
    for _ in range(2):
        call_command("seed_demo", stdout=io.StringIO())
    company = Company.objects.get(slug="istiak-ads-demo")
    with tenant_context(company):
        assert DailyReport.objects.count() == 93
        assert ReportTimeSnapshot.objects.count() == 93
        assert Meeting.objects.count() == 11
        assert BreakEntry.objects.count() == 11
        report = DailyReport.objects.get(public_id="2026-11-03-IA-1024")
        body = report_dto(report)
        assert body["time"]["meetings"][0]["id"] == "M-0002"
        assert body["time"]["meetingSeconds"] == 2700
        assert body["time"]["breakSeconds"] == 4500
        assert body["done"][0]["text"] == "Reviewed Shapla Foods headlines with the client"
        assert "waiting for website admin access" in body["dayNote"]
        assert DailyReport.objects.filter(employee__employee_code="IA-1024").count() == 30
        assert not DailyReport.objects.filter(public_id="2026-11-05-IA-1024").exists()
        october = report_dto(DailyReport.objects.get(public_id="2026-10-20-IA-1024"))
        assert october["submittedAt"].startswith("2026-10-21")
        assert october["time"]["meetings"][0]["id"] == "seed-meeting:2026-10-20"
        periods = dict(PeriodReport.objects.values_list("public_id", "status"))
        assert periods == {
            "monthly:2026-10-01:IA-1024": "submitted",
            "weekly:2026-10-26:IA-1024": "submitted",
            "weekly:2026-11-02:IA-1024": "draft",
        }
        draft = PeriodReport.objects.get(public_id="weekly:2026-11-02:IA-1024")
        assert draft.source_report_ids[0] == "2026-11-02-IA-1024"
        assert draft.coverage["missingDates"] == ["2026-11-05"]  # 8 Nov is leave
    admin = signed_in(User.objects.get(username="sadia.karim"))
    page = admin.get("/api/v1/admin/reports?page=999&kind=daily").json()
    assert page["page"] == 2 and page["pageSize"] == 50 and page["total"] == 93
    assert len(page["items"]) == 43
    assert admin.get("/api/v1/admin/reports?page=1.2").status_code == 422
