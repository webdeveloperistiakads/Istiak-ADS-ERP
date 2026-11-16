"""Local development settings."""

from .base import *  # noqa: F403
from .base import env

DEBUG = env.bool("DJANGO_DEBUG", default=True)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])
CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS", default=["http://localhost:3000", "http://127.0.0.1:3000"]
)
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
# Without FIELD_ENCRYPTION_KEYS, derive a development-only key from SECRET_KEY.
ALLOW_DERIVED_ENCRYPTION_KEY = True
STELLAR_CLIENT = env("STELLAR_CLIENT", default="fake")
