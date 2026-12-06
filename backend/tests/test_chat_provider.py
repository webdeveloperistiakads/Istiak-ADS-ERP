"""Istiak AI chat provider: Gemini when chosen, the own model as the fallback."""

import pytest
from django.conf import settings
from django.test import override_settings

from ai.client import AIUnavailable, get_gemini_chat_client
from assistant import services
from tests.test_assistant import FakeClient

pytestmark = pytest.mark.django_db


def test_gemini_is_used_only_when_chosen_and_keyed():
    with override_settings(IRIS_CHAT_PROVIDER="ollama", GEMINI_API_KEY="k", GEMINI_CHAT_MODEL="m"):
        assert get_gemini_chat_client() is None
    with override_settings(IRIS_CHAT_PROVIDER="gemini", GEMINI_API_KEY="", GEMINI_CHAT_MODEL="m"):
        assert get_gemini_chat_client() is None
    with override_settings(IRIS_CHAT_PROVIDER="gemini", GEMINI_API_KEY="k", GEMINI_CHAT_MODEL="m"):
        client = get_gemini_chat_client()
        assert client.model == "m"
        assert "generativelanguage.googleapis.com" in client.base_url


def _run(monkeypatch, first, second):
    monkeypatch.setattr(services, "get_gemini_chat_client", lambda: first)
    monkeypatch.setattr(services, "get_client", lambda: second)
    monkeypatch.setattr(settings, "IRIS_CHAT_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "IRIS_FALLBACK_PROVIDER", "ollama")
    monkeypatch.setattr(services, "tool_specs", lambda user: [])
    monkeypatch.setattr(services, "system_prompt", lambda *a, **k: "system")
    events = list(services.answer_events(None, None, "kemon acho??"))
    return "".join(value for kind, value in events if kind == "delta")


def test_gemini_answers_first_and_ollama_is_not_called(monkeypatch):
    gemini, own = FakeClient(("আমি ", "ভালো আছি।")), FakeClient(("local",))
    assert _run(monkeypatch, gemini, own) == "আমি ভালো আছি।"
    assert own.calls == []


def test_ollama_answers_when_gemini_is_down(monkeypatch):
    gemini, own = FakeClient(error=True), FakeClient(("local ", "answer"))
    assert _run(monkeypatch, gemini, own) == "local answer"


def test_offline_message_when_both_are_down(monkeypatch):
    out = _run(monkeypatch, FakeClient(error=True), FakeClient(error=True))
    assert out == services.OFFLINE_MESSAGE
    assert AIUnavailable  # both failures were absorbed, none raised


def test_chat_list_marks_only_chats_where_a_task_was_created(company_a):
    import datetime as dt
    import json

    from django.utils import timezone

    from assistant.models import Conversation, Message
    from assistant.views import conversation_dto
    from core.tenancy import tenant_context
    from tasks.models import IrisTaskDraft
    from tests.conftest import make_employee

    with tenant_context(company_a):
        user = make_employee(company_a, "IA-9001", "icon.user").user
        plain = Conversation.objects.create(user=user, title="kemon acho?")
        Message.objects.create(conversation=plain, role=Message.Role.ASSISTANT, content="ভালো")
        made = Conversation.objects.create(user=user, title="Banner task")
        draft = IrisTaskDraft.objects.create(
            user=user, expires_at=timezone.now() + dt.timedelta(days=1)
        )
        Message.objects.create(
            conversation=made,
            role=Message.Role.ASSISTANT,
            content=json.dumps({"type": "task_drafts", "draft_batch_id": str(draft.id)}),
        )
        assert conversation_dto(made)["taskCreated"] is False  # drafted, not confirmed yet
        draft.confirmed_at = timezone.now()
        draft.save()
        assert conversation_dto(made)["taskCreated"] is True
        assert conversation_dto(plain)["taskCreated"] is False
