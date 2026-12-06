"""Istiak AI voice through Gemini: the audio itself is sent; a fake API, never the real one."""

import base64
import json

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from assistant import gemini_voice
from assistant.models import Message
from tasks.models import IrisTaskDraft
from tests.conftest import csrf_headers, make_user, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

CHAT = "/api/v1/assistant/chat"
AUDIO = b"\x1aE\xdf\xa3 fake webm bytes"
KEY = "test-gemini-key-not-real"


@pytest.fixture(autouse=True)
def gemini(settings):
    settings.IRIS_VOICE_PROVIDER = "gemini"
    settings.GEMINI_API_KEY = KEY
    settings.IRIS_ENABLED = True


def text_reply(text):
    return {"candidates": [{"content": {"role": "model", "parts": [{"text": text}]}}]}


def call_reply(name, args):
    part = {"functionCall": {"name": name, "args": args}, "thoughtSignature": "sig-1"}
    return {"candidates": [{"content": {"role": "model", "parts": [part]}}]}


def fake_generate(monkeypatch, *replies):
    sent, queue = [], list(replies)

    def generate(body):
        sent.append(json.loads(json.dumps(body)))
        reply = queue.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(gemini_voice, "generate", generate)
    return sent


def send_voice(client, content_type="audio/webm;codecs=opus", data=AUDIO):
    client.get("/api/v1/auth/csrf")
    upload = SimpleUploadedFile("voice-note.webm", data, content_type=content_type)
    return client.post(
        CHAT, {"audio": upload}, HTTP_ACCEPT="text/event-stream", **csrf_headers(client)
    )


def events(response):
    body = b"".join(response.streaming_content).decode()
    return [json.loads(line[6:]) for line in body.split("\n") if line.startswith("data: ")]


def test_the_audio_itself_goes_to_gemini_with_the_iris_prompt(company_a, monkeypatch):
    sent = fake_generate(monkeypatch, text_reply("আজ তিনজন উপস্থিত।"))
    client = signed_in(make_user(company_a, "voice.admin", role="admin"))

    stream = events(send_voice(client))

    part = sent[0]["contents"][0]["parts"][0]["inlineData"]
    assert part["mimeType"] == "audio/webm"
    assert base64.b64decode(part["data"]) == AUDIO
    system = sent[0]["systemInstruction"]["parts"][0]["text"]
    assert "You are **Istiak AI**" in system and "VOICE MESSAGE" in system
    names = [d["name"] for d in sent[0]["tools"][0]["functionDeclarations"]]
    assert "create_task_drafts" in names and len(names) > 1
    assert stream[0] == {"status": gemini_voice.ANALYZING}
    assert stream[-1]["text"] == "আজ তিনজন উপস্থিত।"
    assert [m.content for m in Message.all_companies.order_by("created_at")] == [
        gemini_voice.VOICE_NOTE,
        "আজ তিনজন উপস্থিত।",
    ]


def test_a_requested_tool_runs_and_the_model_turn_goes_back_unchanged(company_a, monkeypatch):
    sent = fake_generate(
        monkeypatch,
        call_reply("attendance_on_date", {"date": "2026-11-20"}),
        text_reply("One person was absent."),
    )
    client = signed_in(make_user(company_a, "voice.tool", role="admin"))

    stream = events(send_voice(client))

    model_turn, answer = sent[1]["contents"][1:]
    assert model_turn["parts"][0]["thoughtSignature"] == "sig-1"
    assert answer["parts"][0]["functionResponse"]["name"] == "attendance_on_date"
    assert stream[-1]["text"] == "One person was absent."


def test_spoken_task_requests_become_drafts_to_confirm(company_a, monkeypatch):
    task = {"improved_title": "Send the invoice", "effort_hours": 2, "priority": "high"}
    fake_generate(monkeypatch, call_reply("create_task_drafts", {"tasks": [task]}))
    client = signed_in(make_user(company_a, "voice.tasks", role="admin"))

    stream = events(send_voice(client))

    assert "Send the invoice" in stream[-1]["text"]
    assert IrisTaskDraft.all_companies.count() == 1


def test_a_missing_key_is_explained_and_nothing_is_saved(company_a, settings):
    settings.GEMINI_API_KEY = ""
    client = signed_in(make_user(company_a, "voice.nokey", role="admin"))

    response = send_voice(client)

    assert_error(response, 503, "voice_not_configured")
    assert "GEMINI_API_KEY" in response.json()["message"]
    assert Message.all_companies.count() == 0


def test_a_failed_call_says_why_without_the_key(company_a, monkeypatch):
    fake_generate(monkeypatch, gemini_voice.VoiceFailed("Gemini refused the API key."))
    client = signed_in(make_user(company_a, "voice.fail", role="admin"))

    text = events(send_voice(client))[-1]["text"]

    assert "Gemini refused the API key." in text and KEY not in text


def test_large_recordings_use_the_file_api_and_are_deleted(company_a, monkeypatch):
    monkeypatch.setattr(gemini_voice, "INLINE_MAX_BYTES", 4)
    uploaded, deleted = [], []

    def upload_file(stream, size, mime):
        uploaded.append((stream.read(), size, mime))
        return {"name": "files/abc", "uri": "https://example.invalid/files/abc"}

    monkeypatch.setattr(gemini_voice, "upload_file", upload_file)
    monkeypatch.setattr(gemini_voice, "delete_file", deleted.append)
    sent = fake_generate(monkeypatch, gemini_voice.VoiceFailed("Gemini is not available."))
    client = signed_in(make_user(company_a, "voice.big", role="admin"))

    events(send_voice(client))

    assert uploaded == [(AUDIO, len(AUDIO), "audio/webm")]
    assert sent[0]["contents"][0]["parts"][0]["fileData"]["fileUri"].endswith("files/abc")
    assert deleted == ["files/abc"]  # removed even though the answer failed


def test_the_temp_file_is_deleted_after_processing(company_a, monkeypatch, settings, tmp_path):
    settings.FILE_UPLOAD_MAX_MEMORY_SIZE = 0  # force a temp file
    settings.FILE_UPLOAD_TEMP_DIR = str(tmp_path)
    fake_generate(monkeypatch, text_reply("Done."))
    client = signed_in(make_user(company_a, "voice.temp", role="admin"))

    events(send_voice(client))

    assert list(tmp_path.iterdir()) == []


def test_unsupported_formats_are_refused(company_a):
    client = signed_in(make_user(company_a, "voice.mime", role="admin"))
    assert_error(send_voice(client, content_type="text/plain"), 422, "validation")


def test_the_key_travels_in_a_header_only(monkeypatch):
    seen = {}

    class Response:
        headers = {}

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self):
            return b"{}"

    def urlopen(request, timeout):
        seen["url"], seen["headers"] = request.full_url, dict(request.header_items())
        return Response()

    monkeypatch.setattr(gemini_voice.urllib.request, "urlopen", urlopen)

    gemini_voice.generate({})

    assert seen["url"].endswith("/v1beta/models/gemini-3.8-flash:generateContent")
    assert KEY not in seen["url"] and seen["headers"]["X-goog-api-key"] == KEY


def test_status_reports_gemini_and_whisper_stays_behind_its_flag(company_a):
    client = signed_in(make_user(company_a, "voice.status", role="employee"))
    body = client.get("/api/v1/assistant/voice").json()
    assert body == {"enabled": True, "provider": "gemini", "model": "gemini-3.8-flash"}
    client.get("/api/v1/auth/csrf")
    upload = SimpleUploadedFile("a.webm", AUDIO, content_type="audio/webm")
    headers = csrf_headers(client)
    response = client.post("/api/v1/assistant/transcribe", {"audio": upload}, **headers)
    assert_error(response, 503, "voice_disabled")
