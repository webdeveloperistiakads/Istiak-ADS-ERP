"""Istiak AI chat with the browser's real Accept headers (B16 fix: NotAcceptable became a 500)."""

import json

import pytest
from django.core.cache import cache

from assistant import services
from core.tenancy import tenant_context
from tests.conftest import csrf_client, csrf_headers, make_user, signed_in
from tests.test_assistant import CHAT, FakeClient, stream_events
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

SSE = "text/event-stream"


@pytest.fixture
def fake_ai(monkeypatch):
    client = FakeClient(chunks=("Hello", " there", "."))
    monkeypatch.setattr(services, "get_client", lambda: client)
    return client


@pytest.fixture(autouse=True)
def tenant(company_a):
    with tenant_context(company_a.company_id):
        yield


def chat(client, body, accept):
    """Exactly what frontend/src/lib/iris/http-client.ts sends (plus the CSRF header)."""
    client.get("/api/v1/auth/csrf")
    return client.post(
        CHAT,
        json.dumps(body),
        content_type="application/json",
        HTTP_ACCEPT=accept,
        **csrf_headers(client),
    )


@pytest.mark.parametrize("accept", [SSE, "application/json", "*/*", f"{SSE}, */*;q=0.8"])
def test_chat_streams_for_browser_and_json_accept_headers(company_a, fake_ai, accept):
    client = signed_in(make_user(company_a, "iris.accept", role="admin"))
    response = chat(client, {"message": "Hello"}, accept)
    assert response.status_code == 200
    assert response.streaming
    assert response["Content-Type"].startswith(SSE)
    events = stream_events(response)
    # The service regroups model chunks into whole words before streaming them.
    assert [event["delta"] for event in events if "delta" in event] == ["Hello ", "there."]
    assert events[-1]["done"] is True and events[-1]["text"] == "Hello there."


def test_empty_message_with_sse_accept_is_422_json(company_a, fake_ai):
    client = signed_in(make_user(company_a, "iris.empty", role="employee"))
    response = chat(client, {"message": "   "}, SSE)
    assert_error(response, 422, "validation")
    assert response["Content-Type"].startswith("application/json")
    assert fake_ai.calls == []


def test_signed_out_with_sse_accept_is_401_json(company_a, fake_ai):
    response = chat(csrf_client(), {"message": "Hello"}, SSE)
    assert_error(response, 401, "unauthenticated")
    assert response["Content-Type"].startswith("application/json")


def test_throttled_with_sse_accept_is_429_json(company_a, fake_ai, settings):
    cache.clear()
    rates = dict(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], assistant_chat="1/min")
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": rates}
    client = signed_in(make_user(company_a, "iris.limit", role="admin"))
    first = chat(client, {"message": "Hello"}, SSE)
    assert first.status_code == 200
    stream_events(first)
    response = chat(client, {"message": "Again"}, SSE)
    assert_error(response, 429, "rate_limited")
    assert response["Content-Type"].startswith("application/json")
    cache.clear()


def test_unsupported_accept_is_clean_406_not_500(company_a, fake_ai):
    client = signed_in(make_user(company_a, "iris.png", role="admin"))
    response = chat(client, {"message": "Hello"}, "image/png")
    assert_error(response, 406, "not_acceptable")
    assert fake_ai.calls == []
