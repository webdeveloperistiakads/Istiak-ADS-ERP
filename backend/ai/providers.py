"""Which AI answers, and whether it is reachable.

Primary is IRIS_CHAT_PROVIDER (Gemini when GEMINI_API_KEY is set), the fallback is
IRIS_FALLBACK_PROVIDER (the own Ollama model). Nothing here ever returns a key or a URL.
"""

import json
import logging
import threading
import time
import urllib.error
import urllib.request

from django.conf import settings

from ai.client import (
    GEMINI_OPENAI_URL,
    USER_AGENT,
    AIUnavailable,
    get_client,
    get_gemini_chat_client,
)

logger = logging.getLogger(__name__)

HEALTH_TTL = 30.0  # seconds a health answer is reused, so polling never hammers a provider
_cache: dict = {"at": 0.0, "value": None}
_lock = threading.Lock()


def _provider_client(name: str, gemini=None, own=None):
    return (gemini or get_gemini_chat_client)() if name == "gemini" else (own or get_client)()


def chat_clients(gemini=None, own=None) -> list:
    """[primary, fallback] clients that are configured, primary first, no duplicates.

    `gemini` and `own` are the factories (callers pass theirs so tests can swap them).
    """
    primary = (getattr(settings, "IRIS_CHAT_PROVIDER", "ollama") or "ollama").strip().lower()
    fallback = (getattr(settings, "IRIS_FALLBACK_PROVIDER", "ollama") or "").strip().lower()
    names = [primary] + ([fallback] if fallback and fallback != primary else [])
    clients = [c for c in (_provider_client(n, gemini, own) for n in names) if c is not None]
    return clients or [(own or get_client)()]


def label(client) -> str:
    return getattr(client, "name", "") or "model"


def complete_with_fallback(system: str, user: str, *, json_output=False) -> str:
    """One whole answer: retry the primary once, then the fallback. Raises AIUnavailable."""
    last: AIUnavailable | None = None
    clients = chat_clients()
    for index, client in enumerate(clients):
        for attempt in range(2 if index == 0 else 1):
            try:
                text = client.complete_streamed(system, user, json_output=json_output)
                logger.info("Istiak AI answered via %s", label(client))
                return text
            except AIUnavailable as exc:
                last = exc
                logger.warning("Istiak AI %s failed (%s: %s)", label(client), exc.kind, exc)
                if exc.kind in ("unreachable", "context"):
                    break  # a second try on the same dead provider is wasted time
                if exc.kind == "rate_limit" and attempt == 0:
                    time.sleep(3.0)
    raise last or AIUnavailable("No AI provider.", "unreachable")


def _probe(client) -> bool:
    """True when the provider answers a cheap model-list request. Never sends a prompt."""
    if client is None or not client.base_url:
        return False
    if client.name == "ollama":
        root = client.base_url[:-3] if client.base_url.endswith("/v1") else client.base_url
        url = f"{root}/api/tags"
    else:
        url = f"{client.base_url}/models"
    headers = {"User-Agent": USER_AGENT}
    if client.api_key:
        headers["Authorization"] = f"Bearer {client.api_key}"
    try:
        request = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(request, timeout=4) as response:  # noqa: S310
            response.read(256)
        return True
    except urllib.error.HTTPError as exc:
        return exc.code == 429  # alive, only rate limited
    except (OSError, ValueError):
        return False


def health(*, fresh=False) -> dict:
    """{primary: ok|down, fallback: ok|down|none, active: gemini|ollama|none}, cached 30s."""
    with _lock:
        now = time.monotonic()
        if not fresh and _cache["value"] and now - _cache["at"] < HEALTH_TTL:
            return _cache["value"]
        primary_name = (getattr(settings, "IRIS_CHAT_PROVIDER", "ollama") or "ollama").lower()
        fallback_name = (getattr(settings, "IRIS_FALLBACK_PROVIDER", "") or "").lower()
        primary = _provider_client(primary_name)
        fallback = (
            _provider_client(fallback_name)
            if fallback_name and fallback_name != primary_name
            else None
        )
        primary_ok = _probe(primary)
        fallback_ok = _probe(fallback)
        active = primary_name if primary_ok else (fallback_name if fallback_ok else "none")
        value = {
            "primary": "ok" if primary_ok else "down",
            "fallback": "none" if fallback is None else ("ok" if fallback_ok else "down"),
            "active": active,
        }
        _cache.update(at=now, value=value)
        return value


def status_light(value: dict | None = None) -> str:
    """green = primary OK, amber = running on the fallback, red = nothing reachable."""
    value = value or health()
    if value["primary"] == "ok":
        return "green"
    return "amber" if value["active"] != "none" else "red"


__all__ = ["GEMINI_OPENAI_URL", "chat_clients", "complete_with_fallback", "health", "status_light"]
