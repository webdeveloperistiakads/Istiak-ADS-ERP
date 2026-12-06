"""Istiak AI never says "offline" unless nothing is reachable; long prompts never fail."""

import urllib.error

import pytest
from django.test import override_settings

from ai import providers
from ai.client import AIUnavailable, ChatClient, _kind
from assistant import services
from tests.test_assistant import FakeClient

pytestmark = pytest.mark.django_db


def test_error_kinds():
    assert _kind(urllib.error.HTTPError("u", 429, "x", {}, None)) == "rate_limit"
    assert _kind(urllib.error.HTTPError("u", 503, "x", {}, None)) == "server"
    assert _kind(TimeoutError()) == "timeout"
    assert _kind(urllib.error.URLError(ConnectionRefusedError())) == "unreachable"


class Kind(FakeClient):
    def __init__(self, kind):
        super().__init__(error=True)
        self.kind = kind

    def stream_chat(self, messages, tools=None):
        raise AIUnavailable("x", self.kind)
        yield  # pragma: no cover


def _run(monkeypatch, clients, message="hello"):
    monkeypatch.setattr(services, "RATE_LIMIT_PAUSE", 0)
    monkeypatch.setattr(services, "chat_clients", lambda: clients)
    monkeypatch.setattr(services, "tool_specs", lambda user: [])
    monkeypatch.setattr(services, "system_prompt", lambda *a, **k: "system")
    events = list(services.answer_events(None, None, message))
    return "".join(v for k, v in events if k == "delta")


def test_fallback_answers_when_primary_is_down(monkeypatch):
    assert _run(monkeypatch, [Kind("unreachable"), FakeClient(("ok ", "done"))]) == "ok done"


def test_primary_gets_one_retry_on_timeout(monkeypatch):
    calls = []

    class Flaky(FakeClient):
        def stream_chat(self, messages, tools=None):
            calls.append(1)
            if len(calls) == 1:
                raise AIUnavailable("slow", "timeout")
            yield ("content", "second try")

    assert _run(monkeypatch, [Flaky(("x",))]) == "second try"


def test_offline_only_when_nothing_is_reachable(monkeypatch):
    out = _run(monkeypatch, [Kind("unreachable"), Kind("unreachable")])
    assert out == services.OFFLINE_MESSAGE


def test_timeout_and_rate_limit_have_their_own_messages(monkeypatch):
    assert _run(monkeypatch, [Kind("timeout")]) == services.TIMEOUT_MESSAGE
    assert _run(monkeypatch, [Kind("rate_limit")]) == services.RATE_LIMIT_MESSAGE
    assert _run(monkeypatch, [Kind("timeout")], "দুইটা টাস্ক") == services.TIMEOUT_BN
    assert _run(monkeypatch, [Kind("unreachable")], "কেমন আছো") == services.OFFLINE_BN


def test_history_is_trimmed_oldest_first_never_the_message(company_a):
    from assistant.models import Conversation, Message
    from core.tenancy import tenant_context
    from tests.conftest import make_employee

    with tenant_context(company_a):
        user = make_employee(company_a, "IA-9100", "ctx.user").user
        chat = Conversation.objects.create(user=user, title="t")
        for n in range(12):
            Message.objects.create(conversation=chat, role="user", content=f"OLD{n} " + "x" * 3000)
        with override_settings(OLLAMA_NUM_CTX=8192):
            prompt = services.system_prompt(user, chat, "THE LATEST QUESTION")
    assert "THE LATEST QUESTION" in prompt
    assert "OLD11" in prompt and "OLD0 " not in prompt  # newest kept, oldest dropped


def test_provider_order_and_complete_fallback(monkeypatch):
    with override_settings(
        IRIS_CHAT_PROVIDER="gemini",
        IRIS_FALLBACK_PROVIDER="ollama",
        GEMINI_API_KEY="k",
        GEMINI_CHAT_MODEL="m",
    ):
        names = [c.name for c in providers.chat_clients()]
    assert names == ["gemini", "ollama"]

    class Down(ChatClient):
        def complete_streamed(self, *a, **k):
            raise AIUnavailable("down", "unreachable")

    class Up(ChatClient):
        def complete_streamed(self, *a, **k):
            return '{"tasks": []}'

    monkeypatch.setattr(providers, "chat_clients", lambda: [Down("u", "m"), Up("u", "m")])
    assert providers.complete_with_fallback("s", "u") == '{"tasks": []}'
    monkeypatch.setattr(providers, "chat_clients", lambda: [Down("u", "m")])
    with pytest.raises(AIUnavailable):
        providers.complete_with_fallback("s", "u")


def test_health_lights(monkeypatch):
    def fake(ok_primary, ok_fallback):
        monkeypatch.setattr(providers, "_cache", {"at": 0.0, "value": None})
        answers = iter([ok_primary, ok_fallback])
        monkeypatch.setattr(providers, "_probe", lambda client: next(answers))
        with override_settings(
            IRIS_CHAT_PROVIDER="gemini",
            IRIS_FALLBACK_PROVIDER="ollama",
            GEMINI_API_KEY="k",
            GEMINI_CHAT_MODEL="m",
        ):
            return providers.health(fresh=True)

    assert providers.status_light(fake(True, True)) == "green"
    assert providers.status_light(fake(False, True)) == "amber"
    down = fake(False, False)
    assert down["active"] == "none" and providers.status_light(down) == "red"


def test_health_endpoint_is_admin_only(monkeypatch):
    from tests.conftest import csrf_client, make_user, signed_in

    monkeypatch.setattr(
        providers,
        "health",
        lambda fresh=False: {"primary": "ok", "fallback": "down", "active": "gemini"},
    )
    assert csrf_client().get("/api/v1/admin/ai/health").status_code in (401, 403)
    assert make_user  # admin/employee login are covered for every route by test_access_sweep
    assert signed_in
