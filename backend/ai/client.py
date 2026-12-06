"""One small client for any OpenAI-compatible chat API (Ollama, OpenAI, LM Studio, ...).

Every failure (down, slow, bad JSON, HTTP error) becomes AIUnavailable, so callers can
degrade instead of crashing. Stdlib only: no new dependency.
"""

import json
import urllib.error
import urllib.request

from django.conf import settings


class AIUnavailable(Exception):
    """The AI service could not give an answer in time."""


# Some hosted APIs sit behind a firewall that rejects the default "Python-urllib" agent.
USER_AGENT = "IstiakAdsERP-Iris/1.0"


def _reason(error: Exception) -> str:
    """Safe to log: the error type and HTTP status, never a URL, key, prompt or reply."""
    if isinstance(error, urllib.error.HTTPError):
        return f"HTTP {error.code}"
    if isinstance(error, urllib.error.URLError):
        return f"URLError ({type(error.reason).__name__})"
    return type(error).__name__


class ChatClient:
    def __init__(self, base_url, model, api_key="", timeout=20.0):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api_key = api_key
        self.timeout = timeout

    def _headers(self) -> dict:
        headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def stream(self, system: str, user: str):
        """Yield answer text deltas from the same OpenAI-compatible API, streamed."""
        if not self.base_url:
            raise AIUnavailable("AI is not configured.")
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": 0.2,
            "stream": True,
        }
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=self._headers(),
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310
                for raw in response:
                    line = raw.decode("utf-8").strip()
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    chunk = json.loads(data)
                    delta = chunk["choices"][0].get("delta", {}).get("content") or ""
                    if delta:
                        yield delta
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise AIUnavailable(_reason(e)) from e

    def stream_chat(self, messages: list[dict], tools: list[dict] | None = None):
        """Stream one chat turn that may call tools.

        Yields ("content", text) for answer text as it arrives and, at the end, at most one
        ("tool_calls", [{"id", "name", "arguments"}]) when the model asked for tools.
        """
        if not self.base_url:
            raise AIUnavailable("AI is not configured.")
        body = {"model": self.model, "messages": messages, "temperature": 0.2, "stream": True}
        if tools:
            body["tools"] = tools
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=self._headers(),
            method="POST",
        )
        calls: dict[int, dict] = {}
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310
                for raw in response:
                    line = raw.decode("utf-8").strip()
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    delta = json.loads(data)["choices"][0].get("delta", {})
                    if delta.get("content"):
                        yield ("content", delta["content"])
                    for part in delta.get("tool_calls") or []:
                        call = calls.setdefault(
                            part.get("index", len(calls)), {"id": "", "name": "", "arguments": ""}
                        )
                        call["id"] = part.get("id") or call["id"]
                        if part.get("extra_content"):
                            # Provider data (Gemini's thought signature) that must be sent
                            # back unchanged with the tool result.
                            call["extra_content"] = part["extra_content"]
                        function = part.get("function") or {}
                        call["name"] += function.get("name") or ""
                        arguments = function.get("arguments")
                        if isinstance(arguments, dict):
                            arguments = json.dumps(arguments)
                        call["arguments"] += arguments or ""
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise AIUnavailable(_reason(e)) from e
        if calls:
            yield ("tool_calls", [calls[index] for index in sorted(calls)])

    def complete(self, system: str, user: str, *, json_output=False) -> str:
        if not self.base_url:
            raise AIUnavailable("AI is not configured.")
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": 0.2,
            "stream": False,
        }
        if json_output:
            body["response_format"] = {"type": "json_object"}
            body["max_tokens"] = 2048  # reasoning models spend part of this thinking
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=self._headers(),
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310
                payload = json.loads(response.read())
            text = payload["choices"][0]["message"]["content"]
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            # URLError and TimeoutError are OSErrors; bad JSON is a ValueError.
            raise AIUnavailable(_reason(e)) from e
        if not isinstance(text, str) or not text.strip():
            raise AIUnavailable("Empty answer.")
        return text.strip()

    def vision_complete(
        self, system: str, user_text: str, images_b64: list[tuple[str, str]]
    ) -> str:
        """Analyze one or more base64-encoded images with a vision-capable model."""
        if not self.base_url or not self.model:
            raise AIUnavailable("Vision AI is not configured.")
        content: list[dict] = [{"type": "text", "text": user_text}]
        for mime, b64 in images_b64:
            content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
        body = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": content},
            ],
            "temperature": 0.2,
            "max_tokens": 1024,  # reasoning models spend part of this thinking
            "stream": False,
        }
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=self._headers(),
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310
                payload = json.loads(response.read())
            text = payload["choices"][0]["message"]["content"]
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise AIUnavailable(_reason(e)) from e
        if not isinstance(text, str) or not text.strip():
            raise AIUnavailable("Empty vision answer.")
        return text.strip()


def _resolve_base_url() -> str:
    provider = (getattr(settings, "IRIS_LLM_PROVIDER", "ollama") or "ollama").strip().lower()
    base_url = (getattr(settings, "IRIS_LLM_BASE_URL", "") or settings.AI_BASE_URL or "").strip()
    if provider == "ollama" and base_url and not base_url.rstrip("/").endswith("/v1"):
        base_url = f"{base_url.rstrip('/')}/v1"
    return base_url


def get_client(*, timeout=None) -> ChatClient:
    """The configured client. Tests replace this with a fake; they never call a real model."""
    if not getattr(settings, "IRIS_ENABLED", True):
        return ChatClient("", "", "", 0.0)
    base_url = _resolve_base_url()
    model = (getattr(settings, "IRIS_TEXT_MODEL", "") or settings.AI_MODEL or "").strip()
    api_key = (getattr(settings, "IRIS_LLM_API_KEY", "") or settings.AI_API_KEY or "").strip()
    configured_timeout = getattr(settings, "IRIS_TIMEOUT", settings.AI_TIMEOUT)
    return ChatClient(
        base_url,
        model,
        api_key,
        configured_timeout if timeout is None else timeout,
    )


GEMINI_OPENAI_URL = "https://generativelanguage.googleapis.com/v1beta/openai"


def get_gemini_chat_client(*, timeout=None) -> ChatClient | None:
    """Gemini for Istiak AI chat answers, or None when it is not selected or has no key."""
    if not getattr(settings, "IRIS_ENABLED", True):
        return None
    if (getattr(settings, "IRIS_CHAT_PROVIDER", "ollama") or "").strip().lower() != "gemini":
        return None
    key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    model = (getattr(settings, "GEMINI_CHAT_MODEL", "") or "").strip()
    if not key or not model:
        return None
    configured_timeout = getattr(settings, "IRIS_TIMEOUT", settings.AI_TIMEOUT)
    return ChatClient(
        GEMINI_OPENAI_URL, model, key, configured_timeout if timeout is None else timeout
    )


def get_vision_client(*, timeout=None) -> ChatClient:
    """The configured vision client for image/video frame analysis."""
    if not getattr(settings, "IRIS_ENABLED", True) or not getattr(
        settings, "IRIS_ATTACHMENTS_ENABLED", True
    ):
        return ChatClient("", "", "", 0.0)
    vision_model = (getattr(settings, "IRIS_VISION_MODEL", "") or "").strip()
    if not vision_model:
        return ChatClient("", "", "", 0.0)
    base_url = _resolve_base_url()
    api_key = (getattr(settings, "IRIS_LLM_API_KEY", "") or settings.AI_API_KEY or "").strip()
    configured_timeout = max(
        float(getattr(settings, "IRIS_TIMEOUT", settings.AI_TIMEOUT)),
        300.0,
    )
    return ChatClient(
        base_url,
        vision_model,
        api_key,
        configured_timeout if timeout is None else timeout,
    )
