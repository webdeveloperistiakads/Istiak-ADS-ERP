"""Production settings. Every value comes from the private .env; debug is always off."""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import BASE_DIR, SECRET_KEY, env  # noqa: F401

DEBUG = False
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS")

SESSION_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = True
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
# HSTS is off by default; set SECURE_HSTS_SECONDS=31536000 only after HTTPS works for 1-2 days.
SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=0)
SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False)
SECURE_HSTS_PRELOAD = env.bool("SECURE_HSTS_PRELOAD", default=False)

# Two-factor authentication must default to enabled in production.
TWO_FACTOR_ENABLED = env.bool("TWO_FACTOR_ENABLED", default=True)

# Static and media files (collected outside public_html when serving Django separately).
STATIC_URL = "/static/"
STATIC_ROOT = Path(env("STATIC_ROOT", default=str(BASE_DIR / "staticfiles")))
MEDIA_URL = "/media/"
MEDIA_ROOT = Path(env("MEDIA_ROOT", default=str(BASE_DIR / "mediafiles")))

# Rotating file logging alongside console output.
LOG_DIR = Path(env("LOG_DIR", default=str(BASE_DIR / "logs")))
LOG_DIR.mkdir(parents=True, exist_ok=True)
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "standard": {
            "format": "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "standard",
        },
        "file": {
            "class": "logging.handlers.RotatingFileHandler",
            "filename": str(LOG_DIR / "app.log"),
            "maxBytes": 5 * 1024 * 1024,
            "backupCount": 5,
            "encoding": "utf-8",
            "formatter": "standard",
        },
    },
    "root": {
        "handlers": ["console", "file"],
        "level": env("LOG_LEVEL", default="INFO"),
    },
}


def validate_prod_settings() -> None:
    """Fail fast if required production secrets or database configuration are missing."""
    if not SECRET_KEY or SECRET_KEY == "dev-only-insecure-key-change-in-env":
        raise ImproperlyConfigured(
            "DJANGO_SECRET_KEY must be set to a strong random value in production."
        )
    if not ALLOWED_HOSTS:
        raise ImproperlyConfigured("DJANGO_ALLOWED_HOSTS must not be empty in production.")
    if not CSRF_TRUSTED_ORIGINS:
        raise ImproperlyConfigured("CSRF_TRUSTED_ORIGINS must not be empty in production.")
    if not env("DATABASE_URL", default=""):
        raise ImproperlyConfigured("DATABASE_URL must be set in production.")
    if not env.list("FIELD_ENCRYPTION_KEYS", default=[]):
        raise ImproperlyConfigured("FIELD_ENCRYPTION_KEYS must be set in production.")
    if not env("IDENTIFIER_HMAC_KEY", default=""):
        raise ImproperlyConfigured("IDENTIFIER_HMAC_KEY must be set in production.")


if not os.environ.get("PYTEST_CURRENT_TEST"):
    validate_prod_settings()
