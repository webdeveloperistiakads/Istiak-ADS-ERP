"""Why Istiak AI is offline is logged safely, and unread images are said out loud."""

import io
import json
import logging
import urllib.error

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from ai.client import USER_AGENT, AIUnavailable, ChatClient
from assistant.models import Message
from assistant.services import OFFLINE_MESSAGE, _tool_message
from assistant.views import IMAGE_UNAVAILABLE_MESSAGE
from tests.conftest import csrf_headers, make_user, signed_in

pytestmark = pytest.mark.django_db

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\x00IEND\xaeB`\x82"
CHAT = "/api/v1/assistant/chat"


@pytest.fixture
def employee_api(company_a):
    return signed_in(make_user(company_a, "iris.availability", role="employee"))


def ask(client, **payload) -> str:
    client.get("/api/v1/auth/csrf")
    response = client.post(
        CHAT, json.dumps(payload), content_type="application/json", **csrf_headers(client)
    )
    return b"".join(response.streaming_content).decode()


def test_http_failure_reason_has_the_status_but_no_secret(monkeypatch):
    seen = {}

    def refuse(request, timeout):
        seen["agent"] = request.get_header("User-agent")
        raise urllib.error.HTTPError(
            request.full_url, 401, "bad key sk-secret", {}, io.BytesIO(b"sk-secret")
        )

    monkeypatch.setattr("urllib.request.urlopen", refuse)
    client = ChatClient("https://llm.example/v1", "model", "sk-secret")
    with pytest.raises(AIUnavailable) as caught:
        list(client.stream_chat([{"role": "user", "content": "private words"}]))
    assert str(caught.value) == "HTTP 401"
    assert seen["agent"] == USER_AGENT


def test_provider_data_on_a_tool_call_is_sent_back_unchanged(monkeypatch):
    signature = {"google": {"thought_signature": "opaque"}}
    part = {"index": 0, "id": "1", "function": {"name": "look", "arguments": "{}"}}
    frame = {"choices": [{"delta": {"tool_calls": [{**part, "extra_content": signature}]}}]}
    line = f"data: {json.dumps(frame)}".encode()  # one server-sent line
    monkeypatch.setattr("urllib.request.urlopen", lambda *_a, **_k: io.BytesIO(line))
    ((_, calls),) = ChatClient("https://llm.example/v1", "m").stream_chat([])
    assert _tool_message(calls)["tool_calls"][0]["extra_content"] == signature
    assert (
        "extra_content"
        not in _tool_message([part | {"name": "look", "arguments": ""}])["tool_calls"][0]
    )


def test_disabled_iris_is_offline_and_the_log_says_why(employee_api, caplog):
    with override_settings(IRIS_ENABLED=False), caplog.at_level(logging.WARNING):
        body = ask(employee_api, message="Hello there")
    assert OFFLINE_MESSAGE in body
    assert "AI is not configured." in caplog.text
    assert "Hello there" not in caplog.text


def test_offline_task_request_says_offline_not_misunderstood(employee_api):
    with override_settings(IRIS_ENABLED=False):
        ask(employee_api, message="Create a task: fix the banner")
    assert Message.all_companies.filter(role="assistant").get().content == OFFLINE_MESSAGE


def test_unread_image_is_reported_and_the_text_model_is_not_asked(
    employee_api, tmp_path, monkeypatch
):
    def never(*_args, **_kwargs):
        raise AssertionError("the text model must not guess about an unseen image")

    monkeypatch.setattr("assistant.views.answer_events", never)
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="v",
        IRIS_LLM_BASE_URL="http://vision.invalid/v1",
    ):
        employee_api.get("/api/v1/auth/csrf")
        upload = employee_api.post(
            "/api/v1/assistant/attachments",
            {"file": SimpleUploadedFile("shot.png", PNG, "image/png")},
            **csrf_headers(employee_api),
        )
        assert upload.status_code == 201

        def broken():
            return ChatClient("", "", "")

        monkeypatch.setattr("assistant.attachments.get_vision_client", broken)
        ask(employee_api, message="What is in this?", attachmentIds=[upload.json()["id"]])
    assert Message.all_companies.filter(role="assistant").get().content == IMAGE_UNAVAILABLE_MESSAGE
