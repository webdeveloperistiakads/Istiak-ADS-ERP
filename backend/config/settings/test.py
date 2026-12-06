"""Test settings: dev settings with debug off. DATABASE_URL still comes from .env/environment."""

import os

from .base import REST_FRAMEWORK
from .dev import *  # noqa: F403

DEBUG = False
# Tests never reach the real fingerprint device, whatever backend/.env holds.
os.environ.update(STELLAR_AUTH_USER="", STELLAR_AUTH_CODE="", STELLAR_DEVICE_IDS="")
STELLAR_CLIENT = "fake"
STELLAR_API_KEY = ""
IRIS_LLM_BASE_URL = ""
IRIS_LLM_API_KEY = ""
IRIS_CHAT_PROVIDER = "ollama"  # tests never call Gemini
# Tests never call a real model; AI/voice tests install fakes.
AI_BASE_URL = ""
WHISPER_ENABLED = False
IRIS_VOICE_PROVIDER = "whisper"  # Gemini tests switch it on with a fake API
GEMINI_API_KEY = ""  # never a real key in tests
GEMINI_AUDIO_MODEL = "gemini-3.8-flash"
TWO_FACTOR_ENABLED = True  # tests that need it off use override_settings
WHISPER_MODEL = "small"
WHISPER_PRELOAD = False
# A high ceiling keeps the exhaustive route sweeps deterministic. Individual tests
# override one scope to prove the 429 contract.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_RATES": {
        "user_read": "100000/min",
        "user_write": "100000/min",
        "user_sync": "100000/min",
        "assistant_chat": "100000/min",
        "assistant_upload": "100000/hour",
    },
}
