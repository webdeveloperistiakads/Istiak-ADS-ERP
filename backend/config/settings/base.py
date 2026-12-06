"""Shared settings. Values come from backend/.env (see .env.example); no secrets in code."""

from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=[])

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.sessions",
    "rest_framework",
    "core",
    "accounts",
    "people",
    "attendance",
    "notifications",
    "tasks",
    "kpi",
    "payroll",
    "reports",
    "complaints",
    "ai",
    "assistant",
]

MIDDLEWARE = [
    "core.cors.ApiCorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "core.middleware.RequestIdMiddleware",
    "core.middleware.ApiSessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "core.middleware.TenantContextMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
APPEND_SLASH = False

DATABASES = {"default": env.db("DATABASE_URL")}
if DATABASES["default"]["ENGINE"] == "django.db.backends.sqlite3":
    db_name = Path(DATABASES["default"]["NAME"])
    if not db_name.is_absolute():
        DATABASES["default"]["NAME"] = str(BASE_DIR / db_name)
    # Reserve the writer before an atomic read-then-write to avoid lock-upgrade races.
    DATABASES["default"].setdefault("OPTIONS", {})["transaction_mode"] = "IMMEDIATE"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "accounts.User"
# Resolve disabled users too, so the API can answer 403 (not a silent sign-out).
AUTHENTICATION_BACKENDS = ["django.contrib.auth.backends.AllowAllUsersModelBackend"]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
]

# Storage is UTC; business dates/times use BUSINESS_TIME_ZONE (Asia/Dhaka).
USE_TZ = True
TIME_ZONE = "UTC"
BUSINESS_TIME_ZONE = env("BUSINESS_TIME_ZONE", default="Asia/Dhaka")
LANGUAGE_CODE = "en"
USE_I18N = False

# Session cookie: 120-minute sliding inactivity timeout (docs/backend/backend-plan.md).
SESSION_COOKIE_AGE = 7200
SESSION_SAVE_EVERY_REQUEST = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"

# CSRF: names match the API contract (XSRF-TOKEN cookie, X-XSRF-TOKEN header).
CSRF_COOKIE_NAME = "XSRF-TOKEN"
CSRF_HEADER_NAME = "HTTP_X_XSRF_TOKEN"
CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])
CSRF_FAILURE_VIEW = "core.errors.csrf_failure"
# Only for a frontend on another origin (core/cors.py): exact origins, comma separated.
# Empty (default) = no cross-origin access. Session cookies stay scoped to the API host.
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

X_FRAME_OPTIONS = "DENY"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"

# Stellar RAMS attendance sync (attendance/stellar.py). The real client is not implemented yet.
STELLAR_CLIENT = env("STELLAR_CLIENT", default="disabled")  # disabled | fake | rams
STELLAR_FAKE_FILE = env("STELLAR_FAKE_FILE", default="")
STELLAR_BASE_URL = env("STELLAR_BASE_URL", default="")
STELLAR_ACCOUNT = env("STELLAR_ACCOUNT", default="")
STELLAR_API_KEY = env("STELLAR_API_KEY", default="")
STELLAR_TIMEOUT_SECONDS = env.float("STELLAR_TIMEOUT_SECONDS", default=15.0)

# AI (ai/client.py): any OpenAI-compatible API; defaults to a local Ollama. Empty base URL = off.
AI_BASE_URL = env("AI_BASE_URL", default="http://localhost:11434/v1")
AI_MODEL = env("AI_MODEL", default="qwen2.5:7b")
AI_API_KEY = env("AI_API_KEY", default="")
AI_TIMEOUT = env.float("AI_TIMEOUT", default=120.0)
AI_TEAM_TIMEOUT = env.float("AI_TEAM_TIMEOUT", default=600.0)

# Istiak AI provider (ai/client.py): "ollama" or "openai_compatible".
IRIS_ENABLED = env.bool("IRIS_ENABLED", default=True)
IRIS_LLM_PROVIDER = env("IRIS_LLM_PROVIDER", default="ollama")
IRIS_LLM_BASE_URL = env("IRIS_LLM_BASE_URL", default="")
IRIS_LLM_API_KEY = env("IRIS_LLM_API_KEY", default="")
IRIS_TEXT_MODEL = env("IRIS_TEXT_MODEL", default="")
IRIS_VISION_MODEL = env("IRIS_VISION_MODEL", default="")
IRIS_ATTACHMENTS_ENABLED = env.bool("IRIS_ATTACHMENTS_ENABLED", default=True)
IRIS_ATTACHMENT_RETENTION_DAYS = env.int("IRIS_ATTACHMENT_RETENTION_DAYS", default=30)
# Seconds to wait for the next piece of an answer (streamed), not for the whole answer.
IRIS_REQUEST_TIMEOUT = env.float("IRIS_REQUEST_TIMEOUT", default=AI_TIMEOUT)
IRIS_TIMEOUT = env.float("IRIS_TIMEOUT", default=IRIS_REQUEST_TIMEOUT)

MEDIA_URL = "/media/"
MEDIA_ROOT = Path(env("MEDIA_ROOT", default=str(BASE_DIR / "mediafiles")))

# Istiak AI voice. "gemini" (default) sends the recording itself to Google Gemini; "whisper" is the
# older local speech-to-text, which needs requirements-voice.txt and WHISPER_ENABLED=true.
IRIS_VOICE_PROVIDER = (env("IRIS_VOICE_PROVIDER", default="") or "gemini").strip().lower()
GEMINI_API_KEY = env("GEMINI_API_KEY", default="").strip()
GEMINI_AUDIO_MODEL = (env("GEMINI_AUDIO_MODEL", default="") or "gemini-3.8-flash").strip()
# Istiak AI chat answers. "gemini" uses Google Gemini (much better Bangla); "ollama" uses the
# local/own model above. Empty means gemini when GEMINI_API_KEY is set, otherwise ollama. If
# Gemini is unreachable the answer falls back to the ollama model.
# Read aloud (Bangla and English). A fast text-to-speech model and one of Gemini's voices.
GEMINI_TTS_MODEL = (env("GEMINI_TTS_MODEL", default="") or "gemini-3.1-flash-tts-preview").strip()
GEMINI_TTS_VOICE = (env("GEMINI_TTS_VOICE", default="") or "Kore").strip()
GEMINI_CHAT_MODEL = (env("GEMINI_CHAT_MODEL", default="") or GEMINI_AUDIO_MODEL).strip()
IRIS_CHAT_PROVIDER = (
    (env("IRIS_CHAT_PROVIDER", default="") or ("gemini" if GEMINI_API_KEY else "ollama"))
    .strip()
    .lower()
)
# Primary chat provider is IRIS_CHAT_PROVIDER above; when it fails twice the fallback answers.
IRIS_FALLBACK_PROVIDER = (
    (env("IRIS_FALLBACK_PROVIDER", default="ollama") or "ollama").strip().lower()
)
# Context window asked from Ollama (tokens). Longer prompts get their oldest history trimmed.
OLLAMA_NUM_CTX = env.int("OLLAMA_NUM_CTX", default=8192)
WHISPER_ENABLED = env.bool("WHISPER_ENABLED", default=False)
WHISPER_MODEL = env("WHISPER_MODEL", default="small")
# Load the speech model in the background when an Istiak AI page opens (first answer is faster).
WHISPER_PRELOAD = env.bool("WHISPER_PRELOAD", default=True)

# Google Authenticator 2-step sign-in. false = password only; saved authenticators and backup
# codes are kept, so turning it back on restores them.
TWO_FACTOR_ENABLED = env.bool("TWO_FACTOR_ENABLED", default=True)

# Field encryption / HMAC keys are used from B2 on.
FIELD_ENCRYPTION_KEYS = env.list("FIELD_ENCRYPTION_KEYS", default=[])
IDENTIFIER_HMAC_KEY = env("IDENTIFIER_HMAC_KEY", default="")

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.authentication.StepSessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["core.access.IsFullyAuthenticated"],
    "DEFAULT_THROTTLE_CLASSES": [
        "core.throttles.UserReadThrottle",
        "core.throttles.UserWriteThrottle",
        "core.throttles.SyncUserThrottle",
        "core.throttles.AssistantChatThrottle",
        "core.throttles.AssistantUploadThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "user_read": "120/min",
        "user_write": "30/min",
        "user_sync": "1/min",
        "assistant_chat": "20/min",
        "assistant_upload": "20/hour",
    },
    "DEFAULT_PAGINATION_CLASS": None,
    "EXCEPTION_HANDLER": "core.errors.api_exception_handler",
    "UNAUTHENTICATED_USER": None,
}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", default="INFO")},
}
