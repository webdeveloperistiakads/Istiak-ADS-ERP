"""Istiak AI voice: local-only transcription, in-memory audio and safe validation."""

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
    off = {"enabled": False, "provider": "whisper", "model": "small"}
    assert client.get(VOICE).json() == off
    with override_settings(WHISPER_ENABLED=True, WHISPER_MODEL="small"):
        assert client.get(VOICE).json() == {**off, "enabled": True}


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


def test_transcribe_rejects_audio_over_the_size_bound(company_a):
    client = signed_in(make_user(company_a, "iris.voice.large", role="admin"))
    upload = SimpleUploadedFile(
        "large.wav", b"x" * (voice.MAX_AUDIO_BYTES + 1), content_type="audio/wav"
    )
    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, upload)
    assert_error(response, 422, "validation")
    assert "audio" in response.json()["errors"]


def test_transcribe_accepts_audio_over_sixty_seconds(company_a, monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    client = signed_in(make_user(company_a, "iris.voice.long", role="employee"))

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file(200))

    assert response.status_code == 200
    assert fake.calls[0][0][0] > 190 * 16000


def test_transcribe_stops_at_the_server_safety_bound(company_a, monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    monkeypatch.setattr(voice, "MAX_AUDIO_SECONDS", 2.0)
    client = signed_in(make_user(company_a, "iris.voice.bound", role="employee"))

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file(5))

    assert_error(response, 422, "validation")
    assert fake.calls == []


def test_transcribe_accepts_webm_without_a_duration_header(company_a, monkeypatch):
    """What browser recorders write: a streamed WebM whose header has no duration."""
    import av
    import numpy as np

    class Stream(io.RawIOBase):
        data = bytearray()

        def writable(self):
            return True

        def write(self, chunk):
            self.data += bytes(chunk)
            return len(chunk)

    sink = Stream()
    with av.open(sink, "w", format="webm") as container:
        stream = container.add_stream("libopus", rate=48000)
        stream.layout = "mono"
        for start in range(0, 48000 * 3, 960):
            frame = av.AudioFrame.from_ndarray(
                np.zeros((1, 960), np.int16), format="s16", layout="mono"
            )
            frame.sample_rate, frame.pts = 48000, start
            container.mux(stream.encode(frame))
        container.mux(stream.encode(None))
    fake = FakeModel()
    monkeypatch.setattr(voice, "get_model", lambda: fake)
    client = signed_in(make_user(company_a, "iris.voice.webm", role="employee"))
    upload = SimpleUploadedFile("speech.webm", bytes(sink.data), content_type="audio/webm")

    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, upload)

    assert response.status_code == 200, response.content
    assert 2.9 * 16000 < fake.calls[0][0][0] < 3.1 * 16000


def test_transcribe_rejects_unreadable_audio(company_a):
    client = signed_in(make_user(company_a, "iris.voice.junk", role="employee"))
    upload = SimpleUploadedFile("junk.webm", b"not audio", content_type="audio/webm")
    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, upload)
    assert_error(response, 422, "validation")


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


def test_decoding_is_bounded_against_repetition_loops():
    short = voice.decode_options(2.0, "bn")
    assert short["language"] == "bn"
    assert short["condition_on_previous_text"] is False
    assert short["without_timestamps"] is True
    assert voice.decode_options(139.0, None)["without_timestamps"] is False
    assert short["temperature"] == (0.0, 0.4)
    assert short["max_new_tokens"] == voice.MIN_NEW_TOKENS + 2 * voice.TOKENS_PER_SECOND
    assert voice.decode_options(60.0, None)["max_new_tokens"] == voice.MAX_NEW_TOKENS
    assert "language" not in voice.decode_options(5.0, None)


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("  How many   employees?  ", "How many employees?"),
        ("আজ কতজন উপস্থিত?", "আজ কতজন উপস্থিত?"),
        ("Rahim আজ office এ আছে", "Rahim আজ office এ আছে"),
        (" ្ ។ ៕្៍។៕ ០័៌ ៅះ ៜ់៓ៀ", ""),
        (" अ आँ मवहनग आप ढ़़ई हैं नहीrolled", ""),
        ("...", ""),
    ],
)
def test_clean_transcript_drops_hallucinated_scripts(raw, expected):
    assert voice.clean_transcript(raw) == expected


def test_hallucinated_output_returns_empty_text(company_a, monkeypatch):
    monkeypatch.setattr(voice, "get_model", lambda: FakeModel(" ្ ។ ៕្៍។៕ ០័៌ ៅះ"))
    client = signed_in(make_user(company_a, "iris.voice.soup", role="admin"))
    with override_settings(WHISPER_ENABLED=True):
        response = post_audio(client, audio_file(), language="bn")
    assert response.status_code == 200
    assert response.json() == {"text": ""}


def test_voice_status_warms_the_model_only_when_preload_is_on(company_a, monkeypatch):
    loads = []
    monkeypatch.setattr(voice, "get_model", lambda: loads.append(1))
    monkeypatch.setattr(voice, "_model", None)

    class InlineThread:
        def __init__(self, target, **_kwargs):
            self.target = target

        def start(self):
            self.target()

    monkeypatch.setattr(voice.threading, "Thread", InlineThread)
    client = signed_in(make_user(company_a, "iris.voice.warm", role="employee"))

    with override_settings(WHISPER_ENABLED=True, WHISPER_PRELOAD=False):
        client.get(VOICE)
    assert loads == []
    with override_settings(WHISPER_ENABLED=False, WHISPER_PRELOAD=True):
        client.get(VOICE)
    assert loads == []
    with override_settings(WHISPER_ENABLED=True, WHISPER_PRELOAD=True):
        client.get(VOICE)
    assert loads == [1]


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("how many employees do we have", "How many employees do we have?"),
        ("which tasks need attention tell me", "Which tasks need attention tell me?"),
        ("can you explain this month payroll", "Can you explain this month payroll?"),
        (
            "hello iris summarize today attendance and also check who is late",
            "Hello Istiak AI, summarize today attendance, and also check who is late.",
        ),
        ("আজকে কতজন উপস্থিত আছে", "আজকে কতজন উপস্থিত আছে?"),
        ("আজকে কে কে অফিসে আসে নাই", "আজকে কে কে অফিসে আসে নাই?"),
        ("সবাই আজকে উপস্থিত", "সবাই আজকে উপস্থিত।"),
        ("I want to apply for leave", "I want to apply for leave."),
    ],
)
def test_heuristic_refine_voice_transcript(raw, expected):
    assert voice.heuristic_refine_transcript(raw) == expected


def test_refine_voice_transcript_uses_ai_when_available(monkeypatch):
    class FakeAIClient:
        def complete(self, system, user):
            return "How many employees do we have, and who is on leave today?"

    monkeypatch.setattr("ai.client.get_client", lambda **_kwargs: FakeAIClient())
    with override_settings(AI_BASE_URL="http://localhost:11434/v1"):
        result = voice.refine_voice_transcript(
            "how many employees do we have and who is on leave today"
        )
    assert result == "How many employees do we have, and who is on leave today?"
