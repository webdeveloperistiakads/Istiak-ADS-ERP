import datetime as dt
import io
import json

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from ai import client, team
from ai.client import AIUnavailable
from ai.models import TeamReport
from ai.services import UNAVAILABLE
from core.tenancy import tenant_context
from reports.models import DailyReport, PeriodReport
from tests.conftest import make_employee, make_user, signed_in
from tests.test_dashboards import demo  # noqa: F401

pytestmark = pytest.mark.django_db
FIRST, LAST = dt.date(2026, 11, 2), dt.date(2026, 11, 8)
KEYS = {
    "id",
    "period",
    "label",
    "from",
    "to",
    "summary",
    "suggestions",
    "departments",
    "trend",
    "tasks",
    "submittedReports",
    "expectedReports",
    "lateEvents",
    "highlights",
    "attention",
}


@pytest.fixture
def fake_team(monkeypatch, settings):
    class Fake:
        def __init__(self):
            self.calls = []
            self.error = None
            self.answer = None

        def complete(self, system, text, **options):
            assert options == {"json_output": True}
            self.calls.append(json.loads(text))
            if self.error:
                raise self.error
            ids = [e[0] for e in self.calls[-1]["employees"]]
            return (
                self.answer
                if self.answer is not None
                else json.dumps(
                    {
                        "summary": "Team completed recorded work.",
                        "suggestions": ["Review missing reports."],
                        "highlights": [
                            {
                                "employeeId": code,
                                "title": "Recorded work",
                                "body": "Work evidence is available.",
                            }
                            for code in ids[:2]
                        ],
                        "attention": [],
                    }
                )
            )

    fake = Fake()

    def get_fake(**kwargs):
        assert kwargs == {"timeout": settings.AI_TEAM_TIMEOUT}
        return fake

    monkeypatch.setattr(client, "get_client", get_fake)
    return fake


def test_cache_contract_privacy_and_aggregate(demo, fake_team):  # noqa: F811
    company, admin, _ = demo
    with tenant_context(company):
        row = team.generate("weekly", FIRST, LAST)
        assert set(row.data) == KEYS
        assert row.data["summary"] == "Team completed recorded work."
        assert len(row.data["highlights"]) == 2
        assert row.data["expectedReports"] > 0
        assert team.generate("weekly", FIRST, LAST).pk == row.pk
        assert len(fake_team.calls) == 1
        sent = json.dumps(fake_team.calls[0]).lower()
        for forbidden in (
            "base_salary",
            "salary",
            "password",
            "totp",
            "complaints",
            "sadia karim",
        ):
            assert forbidden not in sent
        assert "rahim uddin" in sent
        assert (
            DailyReport.objects.filter(status="submitted", report_date__range=(FIRST, LAST)).count()
            == row.data["submittedReports"]
        )
        # Frozen source totals and model prose are separated; model cannot set metrics.
        assert set(row.data["departments"][0]) == {"departmentId", "score", "previous"}
    assert admin.get("/api/v1/admin").json()["aiReports"] == [row.data]
    assert len(fake_team.calls) == 1  # reads cannot trigger AI


@pytest.mark.parametrize("failure", [AIUnavailable("down"), TimeoutError(), RuntimeError("bad")])
def test_failure_retried_without_changing_sources(company_a, fake_team, failure):
    make_employee(company_a, "IA-0001", "team.employee")
    fake_team.error = failure
    with tenant_context(company_a):
        row = team.generate("weekly", FIRST, LAST)
        assert row.data["summary"] == UNAVAILABLE
        assert row.source_sha256 == ""
        fake_team.error = None
        recovered = team.generate("weekly", FIRST, LAST)
        assert recovered.pk == row.pk and recovered.data["summary"] != UNAVAILABLE
        assert len(fake_team.calls) == 2
        assert team.generate("weekly", FIRST, LAST).data == recovered.data
        assert len(fake_team.calls) == 2
        assert TeamReport.objects.count() == 1


@pytest.mark.parametrize(
    "answer",
    [
        "not json",
        "[]",
        '{"summary":""}',
        '{"summary":"ok","highlights":[{"employeeId":"IA-9999","title":"x","body":"y"}]}',
    ],
)
def test_invalid_response_falls_back(company_a, fake_team, answer):
    make_employee(company_a, "IA-0001", "team.employee")
    fake_team.answer = answer
    with tenant_context(company_a):
        assert team.generate("weekly", FIRST, LAST).data["summary"] == UNAVAILABLE
        fake_team.answer = None
        assert team.generate("weekly", FIRST, LAST).data["summary"] != UNAVAILABLE
        assert len(fake_team.calls) == 2


def test_names_in_prose_preserve_contract_ids(company_a, fake_team):
    employee = make_employee(company_a, "IA-1024", "rahim.uddin")
    employee.user.full_name = "Rahim Uddin"
    employee.user.save()
    fake_team.answer = json.dumps(
        {
            "summary": "IA-1024 completed the report.",
            "suggestions": ["Follow up with IA-1024."],
            "highlights": [
                {
                    "employeeId": "IA-1024",
                    "title": "IA-1024 delivered",
                    "body": "IA-1024 completed work.",
                }
            ],
            "attention": [
                {
                    "employeeId": "IA-1024",
                    "title": "IA-1024 follow-up",
                    "body": "IA-1024 has upcoming tasks.",
                }
            ],
        }
    )
    with tenant_context(company_a):
        report = team.generate("weekly", FIRST, LAST)
    assert report.data["summary"] == "Rahim Uddin completed the report."
    assert "Rahim Uddin" in fake_team.calls[0]["employees"][0]
    assert report.data["suggestions"] == ["Follow up with Rahim Uddin."]
    for key in ("highlights", "attention"):
        row = report.data[key][0]
        assert row["employeeId"] == "IA-1024"
        assert "Rahim Uddin" in row["title"] and "Rahim Uddin" in row["body"]
        assert "IA-1024" not in row["title"] + row["body"]


def test_legacy_failed_cache_is_retried(company_a, fake_team):
    make_employee(company_a, "IA-0001", "legacy.employee")
    with tenant_context(company_a):
        _, data, digest = team.source_data("weekly", FIRST, LAST)
        legacy = TeamReport.objects.create(
            period="weekly",
            period_from=FIRST,
            period_to=LAST,
            source_sha256=digest,
            data=data,
            model="qwen2.5:7b",
        )
        report = team.generate("weekly", FIRST, LAST)
        assert report.pk == legacy.pk and report.data["summary"] != UNAVAILABLE
    assert len(fake_team.calls) == 1


def test_company_isolation_monthly_and_changed_sources(company_a, company_b, fake_team):
    make_employee(company_a, "IA-0001", "team.a")
    make_employee(company_b, "IA-9999", "team.b")
    with tenant_context(company_a):
        weekly = team.generate("weekly", FIRST, LAST)
        monthly = team.generate("monthly", dt.date(2026, 10, 1), dt.date(2026, 10, 31))
        assert monthly.pk != weekly.pk
        assert "IA-9999" not in json.dumps(fake_team.calls)
    with tenant_context(company_b):
        row = team.generate("weekly", FIRST, LAST)
        assert row.pk != weekly.pk
        assert [r[0] for r in fake_team.calls[-1]["employees"]] == ["IA-9999"]
    admin = signed_in(make_user(company_a, "team.admin", role="admin"))
    assert {r["id"] for r in admin.get("/api/v1/admin").json()["aiReports"]} == {
        weekly.data["id"],
        monthly.data["id"],
    }
    with tenant_context(company_a):
        employee = make_employee(company_a, "IA-0002", "team.new")
        assert employee.employee_code == "IA-0002"
        changed = team.generate("weekly", FIRST, LAST)
        assert changed.pk == weekly.pk and changed.source_sha256 != weekly.source_sha256


def test_command_period_and_company_validation(company_a, fake_team):
    make_employee(company_a, "IA-0001", "command.employee")
    for period, day in [("weekly", "2026-11-02"), ("monthly", "2026-10-01")]:
        output = io.StringIO()
        call_command(
            "ai_team_reports", period=period, date=day, company=company_a.slug, stdout=output
        )
        assert json.loads(output.getvalue())["period"] == period
    with pytest.raises(CommandError):
        call_command("ai_team_reports", period="weekly", date="bad")
    with pytest.raises(CommandError):
        call_command("ai_team_reports", period="weekly", date="2099-01-01")
    with pytest.raises(CommandError):
        call_command("ai_team_reports", period="weekly", company="missing")


def test_submitted_period_sources_only(demo, fake_team):  # noqa: F811
    company, _, _ = demo
    with tenant_context(company):
        team.generate("monthly", dt.date(2026, 10, 1), dt.date(2026, 10, 31))
        expected = PeriodReport.objects.filter(
            status="submitted", period_from__gte="2026-10-01", period_to__lte="2026-10-31"
        ).count()
    assert len(fake_team.calls[0]["periodReports"]) == expected


def test_missing_highlight_uses_factual_metrics_without_another_ai_call(demo, fake_team):  # noqa: F811
    company, _, _ = demo
    fake_team.answer = json.dumps({"summary": "Recorded work.", "highlights": []})
    with tenant_context(company):
        row = team.generate("weekly", dt.date(2026, 11, 9), dt.date(2026, 11, 15))
        assert len(row.data["highlights"]) == 2
        assert all("submitted daily reports" in r["body"] for r in row.data["highlights"])
        assert team.generate("weekly", dt.date(2026, 11, 9), dt.date(2026, 11, 15)).data == row.data
    assert len(fake_team.calls) == 1
