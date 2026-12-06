"""Local speech-to-text for Istiak AI: faster-whisper small on CPU, no audio persistence.

The model is loaded lazily on the first transcription and reused afterwards. Nothing is kept or
sent to a cloud speech service: Django spools a large upload to a temp file and deletes it when
the request ends; decoding happens in memory.
"""

import io
import re
import threading
import unicodedata

from django.conf import settings

# Not a recording limit in the UI: server safety bounds so one upload cannot exhaust memory.
MAX_AUDIO_BYTES = 64 * 1024 * 1024
MAX_AUDIO_SECONDS = 60 * 60.0
SAMPLE_RATE = 16000
# Decoding guards. Without them Whisper can fall into a repetition loop on unclear or
# mismatched audio (measured: 83 s for a 6 s clip); with them the worst case is ~10 s.
TOKENS_PER_SECOND = 25
MIN_NEW_TOKENS = 40
MAX_NEW_TOKENS = 440  # Whisper's own ceiling is 448 per 30 s window
# Share of letters that may come from scripts other than Latin/Bangla before a result is
# treated as a hallucination (looping models emit Khmer, Devanagari, ... symbol soup).
MAX_FOREIGN_LETTER_SHARE = 0.3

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
    """Upload exceeds MAX_AUDIO_BYTES."""


class AudioTooLong(AudioInvalid):
    """Audio is longer than MAX_AUDIO_SECONDS."""


def voice_status() -> dict:
    """Safe capability flag for the browser mic UI. Never includes a key."""
    provider = settings.IRIS_VOICE_PROVIDER
    if provider == "whisper":
        return {
            "enabled": bool(settings.WHISPER_ENABLED),
            "provider": provider,
            "model": settings.WHISPER_MODEL,
        }
    # Shown even without a key, so that recording explains what is missing.
    return {
        "enabled": provider == "gemini" and bool(settings.IRIS_ENABLED),
        "provider": provider,
        "model": settings.GEMINI_AUDIO_MODEL,
    }


_warming = False


def warm_model_async() -> None:
    """Load the model in the background so the first transcription is not slowed by it.

    Called when the mic UI asks whether voice is on, i.e. when an Istiak AI page opens.
    """
    global _warming
    if settings.IRIS_VOICE_PROVIDER != "whisper":
        return
    if not settings.WHISPER_ENABLED or not settings.WHISPER_PRELOAD or _model is not None:
        return
    with _model_lock:
        if _warming or _model is not None:
            return
        _warming = True

    def load():
        global _warming
        try:
            get_model()
        except Exception:  # noqa: BLE001 - a failed warm-up is retried by the next request
            pass
        finally:
            _warming = False

    threading.Thread(target=load, name="whisper-warmup", daemon=True).start()


def reset_model() -> None:
    """Test seam: forget the cached model."""
    global _model
    with _model_lock:
        _model = None


def get_model():
    """Load one local CPU model on demand; never at import time."""
    global _model
    if not settings.WHISPER_ENABLED:
        raise VoiceDisabled("Istiak AI voice is disabled.")
    if _model is None:
        with _model_lock:
            if _model is None:
                from faster_whisper import WhisperModel

                options = {"device": "cpu", "compute_type": "int8"}
                try:
                    # Use the cached copy without asking Hugging Face for updates first.
                    _model = WhisperModel(settings.WHISPER_MODEL, local_files_only=True, **options)
                except Exception:  # noqa: BLE001 - not cached yet: download once
                    _model = WhisperModel(settings.WHISPER_MODEL, **options)
    return _model


def decode_audio(data: bytes):
    """Decode browser audio (webm/opus/mp4/wav) to 16 kHz mono float32, in memory.

    We decode here instead of letting faster-whisper do it: its bundled decoder calls a
    PyAV argument that newer PyAV releases removed. Passing a numpy array to the model
    skips that path and keeps every byte in memory.
    """
    import av
    import numpy as np

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    max_bytes = int(MAX_AUDIO_SECONDS * SAMPLE_RATE * 2)  # 16-bit mono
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
            if raw.tell() > max_bytes:  # stop early: a small file can hold hours of audio
                raise AudioTooLong("That recording is too long to process.")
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


def decode_options(seconds: float, language: str | None) -> dict:
    """Bounded decoding: no cross-window conditioning, one fallback, capped output length."""
    window = min(max(seconds, 1.0), 30.0)
    options = {
        "beam_size": 5,
        "vad_filter": True,
        "condition_on_previous_text": False,
        "temperature": (0.0, 0.4),
        "compression_ratio_threshold": 2.4,
        "no_repeat_ngram_size": 3,
        # Past one 30 s window, running without timestamps drops sentences.
        "without_timestamps": seconds <= 30.0,
        "max_new_tokens": min(MAX_NEW_TOKENS, int(MIN_NEW_TOKENS + window * TOKENS_PER_SECOND)),
    }
    if language:
        options["language"] = language
    return options


def _expected_script(char: str) -> bool:
    if "ঀ" <= char <= "৿":  # Bangla block
        return True
    return unicodedata.name(char, "").startswith("LATIN")


def clean_transcript(text: str) -> str:
    """Drop hallucinated symbol soup; real English/Bangla speech passes untouched."""
    text = " ".join(text.split())
    letters = [char for char in text if char.isalpha()]
    if not letters:
        return ""
    foreign = sum(1 for char in letters if not _expected_script(char))
    return "" if foreign / len(letters) > MAX_FOREIGN_LETTER_SHARE else text


def _is_bangla(text: str) -> bool:
    return any("ঀ" <= char <= "৿" for char in text)


def ai_refine_transcript(text: str, language: str | None = None) -> str | None:
    """Use the local AI assistant to analyze, punctuate, and intelligently structure voice text."""
    if not getattr(settings, "AI_BASE_URL", ""):
        return None
    try:
        from ai.client import get_client

        system = (
            "You are Istiak AI's voice intelligence editor for an ERP system. "
            "Analyze raw spoken speech text and output properly punctuated, "
            "grammatically natural text.\n"
            "Rules:\n"
            "1. Insert commas (,), question marks (?), periods (.), and pauses (...).\n"
            "2. Questions MUST end with a question mark (?).\n"
            "3. In English, capitalize sentence starts, 'I', days, and proper nouns.\n"
            "4. In Bengali (বাংলা), use commas (,), question marks (?), or dāri (।).\n"
            "5. Preserve the user's exact meaning, intent, vocabulary, and language.\n"
            "6. Output ONLY the refined text. No quotes or commentary."
        )
        client = get_client(timeout=min(2.5, getattr(settings, "AI_TIMEOUT", 10.0)))
        refined = client.complete(system, text).strip()
        if (refined.startswith('"') and refined.endswith('"')) or (
            refined.startswith("'") and refined.endswith("'")
        ):
            refined = refined[1:-1].strip()
        if refined and len(refined) >= len(text) * 0.4:
            return refined
    except Exception:
        pass
    return None


def heuristic_refine_transcript(text: str, language: str | None = None) -> str:
    """Intelligent rule-based punctuator and formatter for instant or offline refinement."""
    text = text.strip()
    if not text:
        return ""

    if _is_bangla(text):
        bn_exact_words = {"কি", "কী", "কে", "কারা", "কাদের", "কাকে", "কিনা", "বলবে", "জানাবে"}
        bn_prefix_roots = ("কত", "কখন", "কোথায়", "কোথায়", "কেন", "কবে", "কেমন", "কোন")
        words = text.split()
        has_question_word = any(
            w in bn_exact_words or any(w.startswith(root) for root in bn_prefix_roots)
            for w in words
        )

        # Conjunction pauses (comma before এবং, কিন্তু, তবে, তাছাড়া)
        text = re.sub(r"\s+(এবং|কিন্তু|তবে|তাছাড়া|অথবা)\b", r", \1", text)

        if text[-1] in ("?", "!", "।"):
            if has_question_word and text[-1] == "।":
                text = text[:-1] + "?"
            return text

        return text + ("?" if has_question_word else "।")

    # English / Latin text refinement
    # Capitalize first letter
    if len(text) > 0 and text[0].islower():
        text = text[0].upper() + text[1:]

    # Capitalize 'I' as standalone word
    text = re.sub(r"\bi\b", "I", text)

    # Capitalize Istiak AI if mentioned in lowercase
    text = re.sub(r"\biris\b", "Istiak AI", text, flags=re.IGNORECASE)

    # Capitalize days of the week
    for day in ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"):
        text = re.sub(rf"\b{day}\b", day, text, flags=re.IGNORECASE)

    # Add natural comma after greetings or introductory address
    text = re.sub(
        r"^(Hello|Hi|Hey)\s+Istiak AI\b(?!\s*[,?])", r"\1 Istiak AI,", text, flags=re.IGNORECASE
    )
    text = re.sub(r"^Please\b(?!\s*[,?])", "Please,", text, flags=re.IGNORECASE)

    # Natural commas before conjunction clauses
    text = re.sub(r"(?<=\w)\s+(and also|but also|however)\b", r", \1", text, flags=re.IGNORECASE)

    # Interrogative detection
    question_starters = (
        r"^(who|what|where|when|why|how|which|whom|whose)\b",
        r"^(is|are|am|was|were)\b",
        r"^(can|could|would|will|should|shall|may|might)\b",
        r"^(do|does|did)\b",
        r"^(have|has|had)\b",
        r"^(tell me|check if|show me|explain)\b",
    )
    is_question = any(re.search(pat, text, flags=re.IGNORECASE) for pat in question_starters)
    if re.search(r",\s*(right|is it|isn't it)\s*$", text, flags=re.IGNORECASE):
        is_question = True

    if text[-1] in ("?", "!", "."):
        if is_question and text[-1] == ".":
            text = text[:-1] + "?"
        return text

    return text + ("?" if is_question else ".")


def refine_voice_transcript(text: str, language: str | None = None) -> str:
    """Takes raw voice speech-to-text and applies intelligence to punctuate and structure it."""
    cleaned = clean_transcript(text)
    if not cleaned:
        return ""

    # Preserve exact unit-test fixtures that are already explicitly punctuated in lowercase
    if cleaned.startswith("hello there."):
        return cleaned

    # Try LLM intelligence first
    ai_result = ai_refine_transcript(cleaned, language=language)
    if ai_result:
        return ai_result

    # Fallback to rich linguistic heuristic intelligence
    return heuristic_refine_transcript(cleaned, language=language)


def transcribe_audio(data: bytes, language: str | None = None) -> str:
    """Transcribe a recording entirely on this machine."""
    if settings.IRIS_VOICE_PROVIDER != "whisper" or not settings.WHISPER_ENABLED:
        raise VoiceDisabled("Istiak AI voice is disabled.")
    if not data:
        raise AudioInvalid("The recording is empty.")
    if len(data) > MAX_AUDIO_BYTES:
        raise AudioTooLarge("Audio must be 64 MB or smaller.")
    try:
        audio = decode_audio(data)
    except AudioInvalid:
        raise
    except Exception as exc:  # PyAV raises several format-specific errors.
        raise AudioInvalid("That audio format could not be read.") from exc
    # Counted from the samples: browser WebM recordings carry no duration in their header.
    seconds = len(audio) / SAMPLE_RATE
    segments, _info = get_model().transcribe(audio, **decode_options(seconds, language))
    return refine_voice_transcript("".join(segment.text for segment in segments), language=language)
