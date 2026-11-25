"""Local development settings."""

import socket

from .base import *  # noqa: F403
from .base import env


def lan_frontend_origins(port: int = 3000, scheme: str = "http") -> list[str]:
    """This PC's LAN IPv4 addresses, so a phone on the same Wi-Fi can use `next dev`."""
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        return []
    ips = sorted({info[4][0] for info in infos})
    return [f"{scheme}://{ip}:{port}" for ip in ips if not ip.startswith(("127.", "169.254."))]


DEBUG = env.bool("DJANGO_DEBUG", default=True)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])
if ".trycloudflare.com" not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(".trycloudflare.com")

CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS",
    default=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://localhost:3002",
        "http://127.0.0.1:3002",
    ],
)
for port in (3000, 3001, 3002):
    for host in ("localhost", "127.0.0.1"):
        origin = f"http://{host}:{port}"
        if origin not in CSRF_TRUSTED_ORIGINS:
            CSRF_TRUSTED_ORIGINS.append(origin)

if "https://*.trycloudflare.com" not in CSRF_TRUSTED_ORIGINS:
    CSRF_TRUSTED_ORIGINS.append("https://*.trycloudflare.com")
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
# Phones on the same network open the frontend at http://<LAN IP>:3000; `next dev` proxies
# /api here, so that origin must pass Django's CSRF check. Dev only; prod lists origins.
# `npm run dev:https` serves the same app over HTTPS on 3443 (browsers only allow the
# microphone on HTTPS or localhost).
if env.bool("DEV_TRUST_LAN_ORIGINS", default=True):
    lan = [
        *lan_frontend_origins(3000),
        *lan_frontend_origins(3001),
        *lan_frontend_origins(3002),
        "https://localhost:3443",
        "https://127.0.0.1:3443",
        *lan_frontend_origins(3443, "https"),
    ]
    CSRF_TRUSTED_ORIGINS += [o for o in lan if o not in CSRF_TRUSTED_ORIGINS]
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
# Without FIELD_ENCRYPTION_KEYS, derive a development-only key from SECRET_KEY.
ALLOW_DERIVED_ENCRYPTION_KEY = True
STELLAR_CLIENT = env("STELLAR_CLIENT", default="fake")
