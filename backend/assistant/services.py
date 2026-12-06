"""Istiak AI answer pipeline: build a small private prompt, stream words, never write data."""

import datetime as dt
import json
import logging
import re
from contextlib import closing
from pathlib import Path

from django.conf import settings

from ai.client import AIUnavailable, get_client, get_gemini_chat_client
from assistant.context import context_json
from assistant.models import Message
from assistant.tools import describe, parse_arguments, run_tool, tool_specs
from attendance.policy import business_today

logger = logging.getLogger(__name__)

OFFLINE_MESSAGE = "Istiak AI is offline right now"
HISTORY_LIMIT = 12
MAX_TOOL_ROUNDS = 4
CALENDAR_DAYS = 14
# Text before a tool call is usually a plan ("let me check..."); hold it back until the
# model has clearly started the real answer.
FLUSH_AFTER_CHARS = 200
MAX_TOOL_RESULT_CHARS = 6000
ALLOWED_CHANNELS = {"app", "whatsapp"}

_PROMPT_PATH = Path(__file__).resolve().parent / "prompts" / "iris_system.md"
SYSTEM_PROMPT = _PROMPT_PATH.read_text(encoding="utf-8")


def _normalize_channel(channel: str | None) -> str:
    return channel if channel in ALLOWED_CHANNELS else "app"


def calendar_text(today: dt.date | None = None) -> str:
    """Today plus the previous days with weekday names, so the model never counts dates."""
    today = today or business_today()
    lines = []
    for offset in range(CALENDAR_DAYS):
        day = today - dt.timedelta(days=offset)
        label = " (today)" if offset == 0 else " (yesterday)" if offset == 1 else ""
        lines.append(f"{day.isoformat()} {day.strftime('%A')}{label}")
    return "\nCALENDAR (Asia/Dhaka, newest first):\n" + "\n".join(lines)


def system_prompt(user, conversation, message: str, channel: str = "app") -> str:
    from django.utils import timezone

    from attendance.policy import business_tz
    from people.models import Employee

    now_dt = timezone.now().astimezone(business_tz())
    now_str = now_dt.strftime("%a, %d %b %Y, %I:%M %p").replace(" 0", " ")

    user_name = user.full_name or user.username or ""
    role = user.role or ""

    emp = Employee.objects.filter(user=user).select_related("department").first()
    if emp:
        dept = (emp.department.name if emp.department else "") or "General"
        office_start = (
            emp.office_start.strftime("%I:%M %p").lstrip("0") if emp.office_start else "10:00 AM"
        )
        office_end = (
            emp.office_end.strftime("%I:%M %p").lstrip("0") if emp.office_end else "7:00 PM"
        )
    else:
        dept = "All" if role == "admin" else "General"
        office_start = "10:00 AM"
        office_end = "7:00 PM"

    ctx_json = context_json(user) or ""
    safe_channel = _normalize_channel(channel)

    rendered = (
        SYSTEM_PROMPT.replace("{user_name}", user_name)
        .replace("{role}", role)
        .replace("{department}", dept)
        .replace("{channel}", safe_channel)
        .replace("{now}", now_str or "")
        .replace("{office_start}", office_start)
        .replace("{office_end}", office_end)
        .replace("{context_data}", f"\nCONTEXT (JSON):\n{ctx_json}")
    )

    parts = [rendered, calendar_text()]
    earlier = list(conversation.messages.order_by("-created_at")[:HISTORY_LIMIT])[::-1]
    if earlier:
        lines = "\n".join(
            f"{'User' if row.role == Message.Role.USER else 'Istiak AI'}: {row.content}"
            for row in earlier
        )
        parts.append("\nCONVERSATION SO FAR (oldest first):\n" + lines)
    parts.append("\nUSER QUESTION (answer in this language):\n" + message)
    return "\n".join(parts)


class WordSplitter:
    """Turn model token chunks into whole words so the UI can render word by word."""

    def __init__(self):
        self.pending = ""

    def feed(self, text: str) -> list[str]:
        self.pending += text
        # Preserve newlines/indentation: Markdown tables, lists and code need them.
        words, boundary = [], 0
        for match in re.finditer(r"\S+\s+", self.pending):
            words.append(self.pending[boundary : match.end()])
            boundary = match.end()
        self.pending = self.pending[boundary:]
        return words

    def flush(self) -> list[str]:
        rest, self.pending = self.pending, ""
        return [rest] if rest else []


def as_words(deltas):
    splitter = WordSplitter()
    for delta in deltas:
        if delta:
            yield from splitter.feed(delta)
    yield from splitter.flush()


def _tool_message(calls) -> dict:
    return {
        "role": "assistant",
        "content": "",
        "tool_calls": [
            {
                "id": call["id"] or f"call_{index}",
                "type": "function",
                "function": {"name": call["name"], "arguments": call["arguments"] or "{}"},
                **({"extra_content": call["extra_content"]} if "extra_content" in call else {}),
            }
            for index, call in enumerate(calls)
        ],
    }


def _chat_clients() -> list:
    """Gemini first when it is the chosen chat provider, then the own (ollama) model."""
    gemini = get_gemini_chat_client()
    return [gemini, get_client()] if gemini else [get_client()]


def answer_events(user, conversation, message: str, channel: str = "app"):
    """Think, look things up with read-only tools, then answer.

    Yields ("status", text) progress lines and ("delta", word) answer words. Any AI failure
    becomes the offline sentence, never an exception. If the first model is unreachable before
    it said anything, the next one answers instead.
    """
    clients = _chat_clients()
    for index, client in enumerate(clients):
        if (yield from _answer_once(client, user, conversation, message, channel)):
            return
        if index + 1 < len(clients):
            logger.warning("Istiak AI: first chat model gave no answer, using the fallback model")
    yield ("delta", OFFLINE_MESSAGE)


def _answer_once(client, user, conversation, message: str, channel: str):
    """One model's try. Returns True once any answer text was sent."""
    emitted = False
    raw: list[str] = []  # dev only: the model's exact words, to tell model errors from UI errors
    try:
        messages = [
            {
                "role": "system",
                "content": system_prompt(user, conversation, message, channel=channel),
            },
            {"role": "user", "content": message},
        ]
        specs = tool_specs(user)
        yield ("status", "Thinking…")
        for round_ in range(MAX_TOOL_ROUNDS + 1):
            tools = specs if round_ < MAX_TOOL_ROUNDS else None  # last round must answer
            words, held, calls = WordSplitter(), "", []
            streaming = tools is None
            with closing(client.stream_chat(messages, tools)) as stream:
                for kind, value in stream:
                    if kind == "tool_calls":
                        calls = value
                        continue
                    if not streaming:
                        held += value
                        if len(held) <= FLUSH_AFTER_CHARS:
                            continue
                        streaming, value, held = True, held, ""
                    raw.append(value)
                    for word in words.feed(value):
                        emitted = True
                        yield ("delta", word)
            if calls and tools:
                messages.append(_tool_message(calls))
                for index, call in enumerate(calls):
                    args = parse_arguments(call["arguments"])
                    yield ("status", describe(call["name"], args))
                    result = run_tool(user, call["name"], args)
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": call["id"] or f"call_{index}",
                            "name": call["name"],
                            "content": json.dumps(result, ensure_ascii=False, default=str)[
                                :MAX_TOOL_RESULT_CHARS
                            ],
                        }
                    )
                continue
            for word in [*words.feed(held), *words.flush()]:
                emitted = True
                yield ("delta", word)
            break
    except AIUnavailable as exc:
        logger.warning("Istiak AI text model unavailable: %s", exc)
    except Exception as exc:  # malformed stream, tool failure: degrade below
        logger.warning("Istiak AI answer failed: %s", type(exc).__name__)
    if settings.DEBUG and raw:
        logger.debug("Istiak AI raw model output: %r", "".join(raw))
    return emitted
