"""Local speech-to-text for Iris: faster-whisper small on CPU, no audio persistence.

The model is loaded lazily on the first transcription and reused afterwards. Audio bytes stay
in memory for the request; nothing is written to disk or sent to a cloud speech service.
"""

import io
import threading

from django.conf import settings

MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_AUDIO_SECONDS = 60.0
# Languages the UI offers. None/"auto" lets Whisper detect the language itself.
SUPPORTED_LANGUAGES = frozenset({"en", "bn"})

_model = None
_model_lock = threading.Lock()


class VoiceError(Exception):
    """Base for safe, mapped voice failures."""


class VoiceDisabled(VoiceError):
    """WHISPER_ENABLED is off."""


class AudioInvalid(VoiceError):
    """Unreadable, empty or unsupported audio."""


class AudioTooLarge(AudioInvalid):
    """Upload exceeds 10 MB."""


class AudioTooLong(AudioInvalid):
    """Audio is longer than 60 seconds."""


def voice_status() -> dict:
    """Safe capability flag for the browser mic UI."""
    return {"enabled": bool(settings.WHISPER_ENABLED), "model": settings.WHISPER_MODEL}


def reset_model() -> None:
    """Test seam: forget the cached model."""
    global _model
    with _model_lock:
        _model = None


def get_model():
    """Load one local CPU model on demand; never at import time."""
    global _model
    if not settings.WHISPER_ENABLED:
        raise VoiceDisabled("Iris voice is disabled.")
    if _model is None:
        with _model_lock:
            if _model is None:
                from faster_whisper import WhisperModel

                _model = WhisperModel(settings.WHISPER_MODEL, device="cpu", compute_type="int8")
    return _model


def audio_seconds(data: bytes) -> float:
    """Read duration from the in-memory container; no temp file is created."""
    import av

    if not data:
        raise AudioInvalid("The recording is empty.")
    try:
        with av.open(io.BytesIO(data)) as container:
            if container.duration is not None:
                return float(container.duration) / av.time_base
            audio_streams = [stream for stream in container.streams if stream.type == "audio"]
            if audio_streams:
                stream = audio_streams[0]
                if stream.duration is not None and stream.time_base is not None:
                    return float(stream.duration * stream.time_base)
    except Exception as exc:  # PyAV raises several format-specific errors.
        raise AudioInvalid("That audio format could not be read.") from exc
    raise AudioInvalid("The recording has no readable duration.")


def decode_audio(data: bytes):
    """Decode browser audio (webm/opus/mp4/wav) to 16 kHz mono float32, in memory.

    We decode here instead of letting faster-whisper do it: its bundled decoder calls a
    PyAV argument that newer PyAV releases removed. Passing a numpy array to the model
    skips that path and keeps every byte in memory.
    """
    import av
    import numpy as np

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    raw = io.BytesIO()
    dtype = None
    with av.open(io.BytesIO(data)) as container:
        frames = container.decode(audio=0)
        while True:
            try:
                frame = next(frames)
            except StopIteration:
                break
            except av.error.InvalidDataError:
                continue
            frame.pts = None
            for resampled in resampler.resample(frame):
                array = resampled.to_ndarray()
                dtype = array.dtype
                raw.write(array)
        for resampled in resampler.resample(None):
            array = resampled.to_ndarray()
            dtype = array.dtype
            raw.write(array)
    if dtype is None:
        raise AudioInvalid("The recording has no audio samples.")
    return np.frombuffer(raw.getbuffer(), dtype=dtype).astype(np.float32) / 32768.0


def normalize_language(value) -> str | None:
    """Map the optional request field to a Whisper language code (None = auto-detect)."""
    if value in (None, "", "auto"):
        return None
    if value not in SUPPORTED_LANGUAGES:
        raise AudioInvalid("Choose English (en), Bangla (bn) or auto.")
    return value


def transcribe_audio(data: bytes, language: str | None = None) -> str:
    """Transcribe up to 60 seconds of audio entirely on this machine."""
    if not settings.WHISPER_ENABLED:
        raise VoiceDisabled("Iris voice is disabled.")
    if not data:
        raise AudioInvalid("The recording is empty.")
    if len(data) > MAX_AUDIO_BYTES:
        raise AudioTooLarge("Audio must be 10 MB or smaller.")
    if audio_seconds(data) > MAX_AUDIO_SECONDS:
        raise AudioTooLong("Audio must be 60 seconds or shorter.")

    audio = decode_audio(data)
    options = {"beam_size": 5, "vad_filter": True}
    if language:
        options["language"] = language
    segments, _info = get_model().transcribe(audio, **options)
    return "".join(segment.text for segment in segments).strip()
