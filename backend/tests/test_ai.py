import io
import json
import urllib.error

import pytest

from ai import client as ai_client
from ai.client import AIUnavailable, ChatClient
from ai.models import ReportSummary
from ai.services import UNAVAILABLE, summarize_report
from reports.models import DailyReport
from tests.conftest import signed_in
from tests.test_reports import draft, submit

pytestmark = pytest.mark.django_db


class FakeAI:
    """Never a real model: records what it was sent and answers (or fails) on demand."""

    def __init__(self, answer="Delivered the client banner; follows up tomorrow.", error=None):
        self.answer, self.error, self.calls = answer, error, []

    def complete(self, system, user):
        self.calls.append(user)
        if self.error:
            raise self.error
        return self.answer


@pytest.fixture
def fake_ai(monkeypatch):
    fake = FakeAI()
    monkeypatch.setattr(ai_client, "get_client", lambda: fake)
    return fake


def submitted(reporting, django_capture_on_commit_callbacks, **changes):
    _, admin, employee = reporting
    own = signed_in(employee.user)
    value = draft(own, dayNote="Waiting on client feedback.", **changes).json()
    with django_capture_on_commit_callbacks(execute=True):
        response = submit(own, value)
    assert response.status_code == 200
    return admin, DailyReport.all_companies.get(public_id=value["id"])


def admin_report(admin, report):
    rows = signed_in(admin).get("/api/v1/admin").json()["reports"]
    return next(r for r in rows if r["id"] == report.public_id)


def test_submit_stores_a_summary_from_report_text_only(
    reporting, fake_ai, django_capture_on_commit_callbacks
):
    admin, report = submitted(reporting, django_capture_on_commit_callbacks)
    assert len(fake_ai.calls) == 1
    sent = fake_ai.calls[0]
    assert "Client delivery" in sent and "Follow up" in sent and "Waiting on client" in sent
    employee = report.employee
    for private in (employee.user.full_name, employee.user.username, "salary", "password"):
        assert private.lower() not in sent.lower()
    stored = ReportSummary.all_companies.get(daily_report=report)
    assert stored.text == fake_ai.answer and len(stored.source_sha256) == 64
    row = admin_report(admin, report)
    assert row["summary"] == fake_ai.answer
    assert row["employeeId"] == employee.employee_code and row["date"] == "2026-11-16"
    assert set(row) == {"id", "employeeId", "date", "submittedAt", "sizeMb", "pages", "summary"}


def test_unchanged_report_never_calls_the_ai_again(
    reporting, fake_ai, django_capture_on_commit_callbacks
):
    admin, report = submitted(reporting, django_capture_on_commit_callbacks)
    assert summarize_report(report) == fake_ai.answer
    assert summarize_report(report) == fake_ai.answer
    admin_report(admin, report)  # reading AdminData never calls the AI
    assert len(fake_ai.calls) == 1
    assert ReportSummary.all_companies.count() == 1


@pytest.mark.parametrize(
    "error", [AIUnavailable("URLError"), AIUnavailable("TimeoutError"), RuntimeError("boom")]
)
def test_ai_down_or_slow_still_saves_the_report(
    reporting, fake_ai, django_capture_on_commit_callbacks, error
):
    fake_ai.error = error
    admin, report = submitted(reporting, django_capture_on_commit_callbacks)
    assert report.status == "submitted"
    assert not ReportSummary.all_companies.exists()
    assert admin_report(admin, report)["summary"] == UNAVAILABLE
    fake_ai.error = None  # back up: the next attempt fills it in
    assert summarize_report(report) == fake_ai.answer
    assert admin_report(admin, report)["summary"] == fake_ai.answer


def test_drafts_are_never_summarized(reporting, fake_ai):
    _, _, employee = reporting
    value = draft(signed_in(employee.user)).json()
    assert summarize_report(DailyReport.all_companies.get(public_id=value["id"])) == UNAVAILABLE
    assert fake_ai.calls == []


def test_client_speaks_openai_chat_completions(monkeypatch):
    seen = {}

    def fake_urlopen(request, timeout):
        seen.update(url=request.full_url, body=json.loads(request.data), timeout=timeout)
        seen["auth"] = request.get_header("Authorization")
        answer = {"choices": [{"message": {"content": "  One sentence.  "}}]}
        return io.BytesIO(json.dumps(answer).encode())

    monkeypatch.setattr(ai_client.urllib.request, "urlopen", fake_urlopen)
    client = ChatClient("http://ai.test/v1/", "qwen2.5:7b", api_key="k", timeout=5)
    assert client.complete("system", "report") == "One sentence."
    assert seen["url"] == "http://ai.test/v1/chat/completions" and seen["timeout"] == 5
    assert seen["body"]["model"] == "qwen2.5:7b" and seen["auth"] == "Bearer k"
    assert [m["role"] for m in seen["body"]["messages"]] == ["system", "user"]


@pytest.mark.parametrize(
    "failure",
    [
        urllib.error.URLError("refused"),
        TimeoutError("slow"),
        lambda: io.BytesIO(b"not json"),
        lambda: io.BytesIO(b'{"choices": []}'),
    ],
)
def test_client_failures_become_ai_unavailable(monkeypatch, failure):
    def fake_urlopen(request, timeout):
        if isinstance(failure, Exception):
            raise failure
        return failure()

    monkeypatch.setattr(ai_client.urllib.request, "urlopen", fake_urlopen)
    with pytest.raises(AIUnavailable):
        ChatClient("http://ai.test/v1", "m").complete("s", "u")


def test_empty_base_url_means_ai_off():
    with pytest.raises(AIUnavailable):
        ChatClient("", "m").complete("s", "u")


def test_team_json_mode_has_bounded_generation(monkeypatch):
    seen = {}

    def fake_urlopen(request, timeout):
        seen.update(json.loads(request.data))
        return io.BytesIO(b'{"choices":[{"message":{"content":"{}"}}]}')

    monkeypatch.setattr(ai_client.urllib.request, "urlopen", fake_urlopen)
    assert (
        ChatClient("http://ai.test/v1", "qwen2.5:7b").complete("system", "facts", json_output=True)
        == "{}"
    )
    assert seen["response_format"] == {"type": "json_object"}
    assert seen["max_tokens"] == 2048


def test_daily_and_team_timeouts_are_separate(settings):
    assert settings.AI_TEAM_TIMEOUT == 600
    settings.AI_TIMEOUT = 120
    assert ai_client.get_client().timeout == 120
    assert ai_client.get_client(timeout=settings.AI_TEAM_TIMEOUT).timeout == 600
    settings.AI_TEAM_TIMEOUT = 900
    assert ai_client.get_client(timeout=settings.AI_TEAM_TIMEOUT).timeout == 900
    assert ai_client.get_client().timeout == 120


def test_iris_provider_ollama_normalizes_v1_and_uses_iris_settings(settings):
    settings.IRIS_ENABLED = True
    settings.IRIS_LLM_PROVIDER = "ollama"
    settings.IRIS_LLM_BASE_URL = "http://ollama.local:11434"
    settings.IRIS_TEXT_MODEL = "qwen2.5:7b"
    settings.IRIS_TIMEOUT = 45.0
    client = ai_client.get_client()
    assert client.base_url == "http://ollama.local:11434/v1"
    assert client.model == "qwen2.5:7b"
    assert client.timeout == 45.0


def test_iris_provider_openai_compatible_sends_bearer_token(settings, monkeypatch):
    settings.IRIS_ENABLED = True
    settings.IRIS_LLM_PROVIDER = "openai_compatible"
    settings.IRIS_LLM_BASE_URL = "https://api.example.com/v1"
    settings.IRIS_LLM_API_KEY = "sk-test-token"
    settings.IRIS_TEXT_MODEL = "gpt-4o-mini"

    captured = {}

    def fake_urlopen(request, timeout):
        captured["url"] = request.full_url
        captured["auth"] = request.headers.get("Authorization")
        captured["body"] = json.loads(request.data)
        return io.BytesIO(b'{"choices":[{"message":{"content":"ok"}}]}')

    monkeypatch.setattr(ai_client.urllib.request, "urlopen", fake_urlopen)
    client = ai_client.get_client()
    assert client.complete("sys", "hi") == "ok"
    assert captured["url"] == "https://api.example.com/v1/chat/completions"
    assert captured["auth"] == "Bearer sk-test-token"
    assert captured["body"]["model"] == "gpt-4o-mini"


def test_iris_disabled_raises_ai_unavailable(settings):
    settings.IRIS_ENABLED = False
    settings.IRIS_LLM_BASE_URL = "https://api.example.com/v1"
    client = ai_client.get_client()
    with pytest.raises(ai_client.AIUnavailable):
        client.complete("sys", "hi")
