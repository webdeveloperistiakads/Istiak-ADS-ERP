"""Iris voice: local-only transcription, in-memory audio and safe validation."""

import io
import wave
from types import SimpleNamespace

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from assistant import voice
from tests.conftest import csrf_headers, make_user, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

VOICE = "/api/v1/assistant/voice"
TRANSCRIBE = "/api/v1/assistant/transcribe"


def wav_bytes(seconds: int = 1) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(b"\x00\x00" * 16000 * seconds)
    return buffer.getvalue()


def audio_file(seconds: int = 1):
    return SimpleUploadedFile("iris.wav", wav_bytes(seconds), content_type="audio/wav")


def post_audio(client, upload=None, **extra):
    client.get("/api/v1/auth/csrf")
    data = {} if upload is None else {"audio": upload}
    data.update(extra)
    return client.post(TRANSCRIBE, data, **csrf_headers(client))


class FakeModel:
    def __init__(self, text=" hello there."):
        self.text = text
        self.calls = []

    def transcribe(self, audio, **kwargs):
        self.calls.append((audio.shape, kwargs))
        return [SimpleNamespace(text=self.text)], SimpleNamespace()


def test_voice_status_reflects_env_flag(company_a):
    client = signed_in(make_user(company_a, "iris.voice.status", role="employee"))
    assert client.get(VOICE).json() == {"enabled": False, "model": "small"}
    with override_settings(WHISPER_ENABLED=True, WHISPER_MODEL="small"):
        assert client.get(VOICE).json() == {"enabled": True, "model": "small"}


def test_transcribe_uses_local_model_with_in_memory_audio(company_a, monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    client = signed_in(make_user(company_a, "iris.voice.ok", role="admin"))

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file())

    assert response.status_code == 200
    assert response.json() == {"text": "hello there."}
    assert 15000 < fake.calls[0][0][0] < 17000  # ~1 s at 16 kHz, decoded in memory
    assert fake.calls[0][1]["vad_filter"] is True


def test_transcribe_rejects_missing_audio(company_a):
    client = signed_in(make_user(company_a, "iris.voice.missing", role="admin"))
    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client)
    assert_error(response, 422, "validation")
    assert "audio" in response.json()["errors"]


def test_transcribe_is_disabled_without_whisper_flag(company_a, monkeypatch):
    def forbidden():
        raise AssertionError("the model must not load while voice is disabled")

    monkeypatch.setattr(voice, "get_model", forbidden)
    client = signed_in(make_user(company_a, "iris.voice.off", role="employee"))
    assert_error(post_audio(client, audio_file()), 503, "voice_disabled")


def test_transcribe_rejects_audio_over_ten_megabytes(company_a):
    client = signed_in(make_user(company_a, "iris.voice.large", role="admin"))
    upload = SimpleUploadedFile(
        "large.wav", b"x" * (voice.MAX_AUDIO_BYTES + 1), content_type="audio/wav"
    )
    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, upload)
    assert_error(response, 422, "validation")
    assert "audio" in response.json()["errors"]


def test_transcribe_rejects_audio_over_sixty_seconds(company_a, monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    monkeypatch.setattr(voice, "audio_seconds", lambda _data: 60.1)
    client = signed_in(make_user(company_a, "iris.voice.long", role="employee"))

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file())

    assert_error(response, 422, "validation")
    assert fake.calls == []


def test_model_failure_is_a_safe_503(company_a, monkeypatch):
    def broken():
        raise RuntimeError("C:\\secret\\model path")

    monkeypatch.setattr(voice, "get_model", broken)
    client = signed_in(make_user(company_a, "iris.voice.broken", role="admin"))
    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file())
    assert_error(response, 503, "voice_unavailable")
    assert "secret" not in response.content.decode()


@pytest.mark.parametrize(
    "sent, expected", [("bn", "bn"), ("en", "en"), ("auto", None), (None, None)]
)
def test_transcribe_passes_optional_language(company_a, monkeypatch, sent, expected):
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    client = signed_in(make_user(company_a, f"iris.voice.lang.{sent}", role="employee"))
    extra = {} if sent is None else {"language": sent}

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file(), **extra)

    assert response.status_code == 200
    assert fake.calls[0][1].get("language") == expected


def test_transcribe_rejects_unknown_language(company_a, monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    client = signed_in(make_user(company_a, "iris.voice.lang.bad", role="admin"))

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file(), language="fr")

    assert_error(response, 422, "validation")
    assert "language" in response.json()["errors"]
    assert fake.calls == []
