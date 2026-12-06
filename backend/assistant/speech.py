"""Read aloud with Gemini speech: a natural Bangla voice that needs nothing installed on the PC.

The text is the answer the user is already looking at. Nothing here reads company data, and the
key never leaves the server.
"""

import base64
import io
import json
import logging
import urllib.error
import urllib.request
import wave

from django.conf import settings

from ai.client import USER_AGENT, AIUnavailable

logger = logging.getLogger(__name__)

MAX_CHARS = 1200
TIMEOUT = 40.0
SAMPLE_RATE = 24000


def _wav(pcm: bytes, rate: int = SAMPLE_RATE) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(pcm)
    return out.getvalue()


def synthesize(text: str) -> bytes:
    """One WAV for the text. Raises AIUnavailable when Gemini is not set up or not reachable."""
    key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    model = (getattr(settings, "GEMINI_TTS_MODEL", "") or "").strip()
    if not key or not model:
        raise AIUnavailable("Speech is not configured.", "unreachable")
    body = {
        "contents": [{"parts": [{"text": text[:MAX_CHARS]}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {
                        "voiceName": getattr(settings, "GEMINI_TTS_VOICE", "Kore") or "Kore"
                    }
                }
            },
        },
    }
    request = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode(),
        headers={
            "x-goog-api-key": key,
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:  # noqa: S310
            payload = json.loads(response.read())
        part = payload["candidates"][0]["content"]["parts"][0]["inlineData"]
        pcm = base64.b64decode(part["data"])
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        reason = (
            f"HTTP {exc.code}" if isinstance(exc, urllib.error.HTTPError) else type(exc).__name__
        )
        logger.warning("Istiak AI speech failed: %s", reason)
        raise AIUnavailable(
            reason, "timeout" if isinstance(exc, TimeoutError) else "error"
        ) from exc
    if not pcm:
        raise AIUnavailable("Empty audio.")
    return _wav(pcm)
