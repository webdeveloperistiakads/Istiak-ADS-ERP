"""Iris: streaming answers, private chats, allow-listed context and graceful AI failure."""

import json

import pytest
from django.conf import settings
from django.core.cache import cache
from django.test import override_settings

from ai.client import AIUnavailable
from assistant import services
from assistant.models import Conversation, Message
from core.tenancy import tenant_context
from tests.conftest import csrf_headers, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

CHAT = "/api/v1/assistant/chat"
CONVERSATIONS = "/api/v1/assistant/conversations"


class FakeClient:
    """No model is called: the fake yields fixed deltas or fails on demand."""

    def __init__(self, chunks=("Hello", " there."), error=False):
        self.chunks = chunks
        self.error = error
        self.calls = []

    def stream(self, system, user):
        self.calls.append((system, user))
        if self.error:
            raise AIUnavailable("offline")
        yield from self.chunks


@pytest.fixture
def fake_ai(monkeypatch):
    client = FakeClient()
    monkeypatch.setattr(services, "get_client", lambda: client)
    return client


@pytest.fixture(autouse=True)
def tenant(company_a):
    """Tests create chats directly, so they need the same tenant scope the views get."""
    with tenant_context(company_a.company_id):
        yield


def stream_events(response):
    events = []
    for raw in response.streaming_content:
        for line in raw.decode("utf-8").splitlines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    return events


def call(client, method, path, data=None):
    if method == "GET":
        return client.get(path)
    client.get("/api/v1/auth/csrf")
    return client.generic(
        method,
        path,
        json.dumps(data or {}),
        content_type="application/json",
        **csrf_headers(client),
    )


def test_chat_streams_words_and_stores_both_messages(company_a, fake_ai):
    admin = make_user(company_a, "iris.admin", role="admin")
    response = post(signed_in(admin), CHAT, {"message": "What can you help me with?"})

    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/event-stream")
    events = stream_events(response)
    assert [event["delta"] for event in events[:-1]] == ["Hello ", "there."]
    done = events[-1]
    assert done["done"] is True
    assert done["text"] == "Hello there."

    conversation = Conversation.objects.get(public_id=done["conversationId"], user=admin)
    assert list(conversation.messages.values_list("role", "content")) == [
        ("user", "What can you help me with?"),
        ("assistant", "Hello there."),
    ]


def test_chat_continues_existing_conversation_with_history(company_a, fake_ai):
    admin = make_user(company_a, "iris.history", role="admin")
    conversation = Conversation.objects.create(user=admin, title="Old chat")
    Message.objects.create(conversation=conversation, role="user", content="Earlier question")
    Message.objects.create(conversation=conversation, role="assistant", content="Earlier answer")

    response = post(
        signed_in(admin),
        CHAT,
        {"conversationId": str(conversation.public_id), "message": "And now?"},
    )
    assert response.status_code == 200
    stream_events(response)
    system, question = fake_ai.calls[0]
    assert "Earlier question" in system
    assert "Earlier answer" in system
    assert question == "And now?"
    assert conversation.messages.count() == 4


def test_employee_context_excludes_other_peoples_private_data(company_a, fake_ai):
    me = make_employee(company_a, "IA-0001", "iris.me")
    other = make_employee(company_a, "IA-0002", "iris.other")

    response = post(signed_in(me.user), CHAT, {"message": "What is my salary?"})
    assert response.status_code == 200
    stream_events(response)
    system = fake_ai.calls[0][0]

    assert me.user.full_name in system
    assert "baseSalary" in system
    assert other.user.full_name not in system
    assert "colleagues" not in system
    assert "leaderboard" not in system
    assert "backupCodesLeft" not in system
    assert "twoFactor" not in system
    assert "security" not in system


def test_admin_context_has_employee_count_but_no_security_fields(company_a, fake_ai):
    make_employee(company_a, "IA-0001", "iris.one")
    make_employee(company_a, "IA-0002", "iris.two")
    admin = make_user(company_a, "iris.count.admin", role="admin")

    response = post(signed_in(admin), CHAT, {"message": "How many employees do we have?"})
    assert response.status_code == 200
    stream_events(response)
    system = fake_ai.calls[0][0]

    assert '"employeeCount": 2' in system
    assert "backupCodesLeft" not in system
    assert "twoFactor" not in system
    assert "settings" not in system
    assert "resets" not in system


def test_user_cannot_read_delete_or_continue_another_users_chat(company_a, fake_ai):
    victim = make_employee(company_a, "IA-0001", "iris.victim")
    intruder = make_employee(company_a, "IA-0002", "iris.intruder")
    conversation = Conversation.objects.create(user=victim.user, title="Private chat")
    Message.objects.create(conversation=conversation, role="user", content="Secret")
    client = signed_in(intruder.user)
    path = f"{CONVERSATIONS}/{conversation.public_id}"

    assert_error(client.get(path), 404, "not_found")
    assert_error(call(client, "DELETE", path), 404, "not_found")
    assert_error(
        post(client, CHAT, {"conversationId": str(conversation.public_id), "message": "Hi"}),
        404,
        "not_found",
    )
    assert client.get(CONVERSATIONS).json() == []
    assert conversation.messages.count() == 1


def test_disabled_account_is_forbidden_on_every_iris_route(company_a):
    user = make_user(company_a, "iris.disabled", role="admin")
    user.is_active = False
    user.save(update_fields=["is_active"])
    conversation = Conversation.objects.create(user=user, title="Old chat")

    for method, path, data in (
        ("GET", CONVERSATIONS, None),
        ("GET", f"{CONVERSATIONS}/{conversation.public_id}", None),
        ("DELETE", f"{CONVERSATIONS}/{conversation.public_id}", None),
        ("POST", CHAT, {"message": "Hi"}),
    ):
        # A disabled session is ended on the first call, so each route gets a fresh one.
        assert_error(call(signed_in(user), method, path, data), 403, "forbidden")


@pytest.mark.parametrize("message", ["", "   " * 10, None, 42])
def test_invalid_message_is_422(company_a, fake_ai, message):
    admin = make_user(company_a, "iris.invalid", role="admin")
    response = post(signed_in(admin), CHAT, {"message": message})
    assert_error(response, 422, "validation")
    assert "message" in response.json()["errors"]


def test_message_over_2000_characters_is_422(company_a, fake_ai):
    admin = make_user(company_a, "iris.long", role="admin")
    response = post(signed_in(admin), CHAT, {"message": "x" * 2001})
    assert_error(response, 422, "validation")
    assert fake_ai.calls == []


def test_ai_down_streams_offline_message_and_saves_it(company_a, fake_ai):
    fake_ai.error = True
    admin = make_user(company_a, "iris.offline", role="admin")

    response = post(signed_in(admin), CHAT, {"message": "Hello?"})
    assert response.status_code == 200
    events = stream_events(response)
    assert events[-1]["text"] == "Iris is offline right now"
    assert (
        Conversation.objects.get(user=admin).messages.last().content == "Iris is offline right now"
    )


def test_chat_is_limited_to_20_messages_per_minute(company_a, fake_ai):
    cache.clear()
    admin = make_user(company_a, "iris.rate", role="admin")
    client = signed_in(admin)
    rates = {**settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], "assistant_chat": "2/min"}
    override = {**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": rates}

    with override_settings(REST_FRAMEWORK=override):
        assert post(client, CHAT, {"message": "one"}).status_code == 200
        assert post(client, CHAT, {"message": "two"}).status_code == 200
        third = post(client, CHAT, {"message": "three"})
        assert_error(third, 429, "rate_limited")
        assert int(third["Retry-After"]) >= 1
    cache.clear()


def test_conversation_list_and_delete_work_for_owner(company_a, fake_ai):
    admin = make_user(company_a, "iris.list", role="admin")
    conversation = Conversation.objects.create(user=admin, title="Keep me")
    other = Conversation.objects.create(user=admin, title="Delete me")
    client = signed_in(admin)

    listing = client.get(CONVERSATIONS).json()
    assert {row["id"] for row in listing} == {str(conversation.public_id), str(other.public_id)}
    detail = client.get(f"{CONVERSATIONS}/{conversation.public_id}").json()
    assert detail["title"] == "Keep me"
    assert detail["messages"] == []

    assert call(client, "DELETE", f"{CONVERSATIONS}/{other.public_id}").status_code == 204
    assert not Conversation.objects.filter(pk=other.pk).exists()
