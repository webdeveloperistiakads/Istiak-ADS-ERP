"""Read aloud: the server turns an answer into a WAV with Gemini speech."""

import io
import wave

import pytest

from ai.client import AIUnavailable
from assistant import speech
from tests.conftest import csrf_client, make_user, post, signed_in

pytestmark = pytest.mark.django_db
URL = "/api/v1/assistant/speak"


def test_wav_wraps_pcm_as_mono_24k():
    out = speech._wav(b"\x00\x01" * 100)
    with wave.open(io.BytesIO(out)) as handle:
        assert (handle.getnchannels(), handle.getframerate(), handle.getsampwidth()) == (
            1,
            24000,
            2,
        )


def test_not_configured_is_unavailable(settings):
    settings.GEMINI_API_KEY = ""
    with pytest.raises(AIUnavailable):
        speech.synthesize("আমি ভালো আছি")


def test_speak_returns_audio_and_validates(company_a, monkeypatch):
    monkeypatch.setattr(speech, "synthesize", lambda text: b"RIFFwav")
    client = signed_in(make_user(company_a, "speak.user"))
    ok = post(client, URL, {"text": "আমি ভালো আছি"})
    assert ok.status_code == 200 and ok["Content-Type"] == "audio/wav" and ok.content == b"RIFFwav"
    empty = post(client, URL, {"text": "  "})
    assert empty.status_code == 422


def test_speak_failure_is_a_clean_503(company_a, monkeypatch):
    def boom(text):
        raise AIUnavailable("HTTP 500", "server")

    monkeypatch.setattr(speech, "synthesize", boom)
    client = signed_in(make_user(company_a, "speak.fail"))
    response = post(client, URL, {"text": "hello"})
    assert response.status_code == 503
    assert b"key" not in response.content.lower()


def test_speak_requires_login():
    assert post(csrf_client(), URL, {"text": "x"}).status_code in (401, 403)
