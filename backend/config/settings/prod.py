"""Production settings. Every value comes from the private .env; debug is always off."""

from .base import *  # noqa: F403
from .base import env

DEBUG = False
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS")

SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
# HSTS is enabled only once every intended subdomain serves HTTPS (docs/backend/backend-plan.md).
SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=0)

# Two-factor authentication must default to enabled in production.
TWO_FACTOR_ENABLED = env.bool("TWO_FACTOR_ENABLED", default=True)
