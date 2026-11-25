"""One small client for any OpenAI-compatible chat API (Ollama, OpenAI, LM Studio, ...).

Every failure (down, slow, bad JSON, HTTP error) becomes AIUnavailable, so callers can
degrade instead of crashing. Stdlib only: no new dependency.
"""

import json
import urllib.request

from django.conf import settings


class AIUnavailable(Exception):
    """The AI service could not give an answer in time."""


class ChatClient:
    def __init__(self, base_url, model, api_key="", timeout=20.0):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api_key = api_key
        self.timeout = timeout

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
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=headers,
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
            raise AIUnavailable(type(e).__name__) from e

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
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=headers,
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
                        function = part.get("function") or {}
                        call["name"] += function.get("name") or ""
                        arguments = function.get("arguments")
                        if isinstance(arguments, dict):
                            arguments = json.dumps(arguments)
                        call["arguments"] += arguments or ""
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise AIUnavailable(type(e).__name__) from e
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
            body["max_tokens"] = 600
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode(),
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310
                payload = json.loads(response.read())
            text = payload["choices"][0]["message"]["content"]
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            # URLError and TimeoutError are OSErrors; bad JSON is a ValueError.
            raise AIUnavailable(type(e).__name__) from e
        if not isinstance(text, str) or not text.strip():
            raise AIUnavailable("Empty answer.")
        return text.strip()


def get_client(*, timeout=None) -> ChatClient:
    """The configured client. Tests replace this with a fake; they never call a real model."""
    if not getattr(settings, "IRIS_ENABLED", True):
        return ChatClient("", "", "", 0.0)
    provider = (getattr(settings, "IRIS_LLM_PROVIDER", "ollama") or "ollama").strip().lower()
    base_url = (getattr(settings, "IRIS_LLM_BASE_URL", "") or settings.AI_BASE_URL or "").strip()
    if provider == "ollama" and base_url and not base_url.rstrip("/").endswith("/v1"):
        base_url = f"{base_url.rstrip('/')}/v1"
    model = (getattr(settings, "IRIS_TEXT_MODEL", "") or settings.AI_MODEL or "").strip()
    api_key = (getattr(settings, "IRIS_LLM_API_KEY", "") or settings.AI_API_KEY or "").strip()
    configured_timeout = getattr(settings, "IRIS_TIMEOUT", settings.AI_TIMEOUT)
    return ChatClient(
        base_url,
        model,
        api_key,
        configured_timeout if timeout is None else timeout,
    )
