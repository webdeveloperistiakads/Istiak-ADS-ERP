"""Istiak AI answer pipeline: build a small private prompt, stream words, never write data."""

import datetime as dt
import json
import logging
import re
import time
from contextlib import closing
from pathlib import Path

from django.conf import settings

from ai.client import AIUnavailable, get_client, get_gemini_chat_client
from ai.providers import chat_clients as _providers
from ai.providers import label
from assistant.context import context_json
from assistant.models import Message
from assistant.tools import describe, parse_arguments, run_tool, tool_specs
from attendance.policy import business_today

logger = logging.getLogger(__name__)

# "Offline" is only said when no provider could be reached at all; every other failure has its
# own sentence so the user knows whether to wait, retry or just resend.
OFFLINE_MESSAGE = "Istiak AI is offline right now"
OFFLINE_BN = "Istiak AI এখন অফলাইনে আছে"
UNAVAILABLE_MESSAGE = "Istiak AI is temporarily unavailable. Please press Retry."
UNAVAILABLE_BN = "Istiak AI সাময়িকভাবে পাওয়া যাচ্ছে না। অনুগ্রহ করে আবার চেষ্টা করুন।"
TIMEOUT_MESSAGE = "This is taking longer than usual and did not finish. Please press Retry."
TIMEOUT_BN = "এটি স্বাভাবিকের চেয়ে বেশি সময় নিচ্ছে এবং শেষ হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।"
RATE_LIMIT_MESSAGE = "Too many requests right now. Please wait a few seconds and press Retry."
RATE_LIMIT_BN = "এই মুহূর্তে অনেক বেশি অনুরোধ। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।"
# Room kept free for the answer and tool results when sizing the prompt.
ANSWER_RESERVE_TOKENS = 1500
RATE_LIMIT_PAUSE = 3.0  # seconds before the one retry after "too many requests"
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
    question = "\nUSER QUESTION (answer in this language):\n" + message
    # The message is sent twice (here and as the user turn), and the system prompt is fixed, so
    # the history only gets what is left of the context window. Oldest lines go first; a long
    # history never makes a request fail.
    window = int(getattr(settings, "OLLAMA_NUM_CTX", 8192))
    used = estimate_tokens("\n".join(parts)) + 2 * estimate_tokens(question) + ANSWER_RESERVE_TOKENS
    budget = window - used
    earlier = list(conversation.messages.order_by("-created_at")[:HISTORY_LIMIT])  # newest first
    kept: list[str] = []
    for row in earlier:
        line = f"{'User' if row.role == Message.Role.USER else 'Istiak AI'}: {row.content}"
        cost = estimate_tokens(line)
        if cost > budget:
            break
        budget -= cost
        kept.append(line)
    if kept:
        parts.append("\nCONVERSATION SO FAR (oldest first):\n" + "\n".join(reversed(kept)))
    parts.append(question)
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


def chat_clients() -> list:
    """Primary model first (Gemini when chosen and keyed), then the fallback (own Ollama)."""
    return _providers(get_gemini_chat_client, get_client)


def estimate_tokens(text: str) -> int:
    """A cheap, safe-side token count: Bangla and other non-Latin text costs ~1 token per char."""
    if not text:
        return 0
    wide = sum(1 for ch in text if ord(ch) > 0x2FF)
    return wide + (len(text) - wide) // 3 + 1


def reply_text(kind: str, message: str) -> str:
    """The sentence shown when no model could answer, in the language the user wrote."""
    bangla = bool(re.search(r"[\u0980-\u09FF]", message or ""))
    if kind == "timeout":
        return TIMEOUT_BN if bangla else TIMEOUT_MESSAGE
    if kind == "rate_limit":
        return RATE_LIMIT_BN if bangla else RATE_LIMIT_MESSAGE
    if kind == "unreachable":
        return OFFLINE_BN if bangla else OFFLINE_MESSAGE
    return UNAVAILABLE_BN if bangla else UNAVAILABLE_MESSAGE


def answer_events(user, conversation, message: str, channel: str = "app"):
    """Think, look things up with read-only tools, then answer.

    Yields ("status", text) progress lines and ("delta", word) answer words. Any AI failure
    becomes a sentence, never an exception. The primary model gets one retry, then the fallback
    model answers; the sentence says why only when none of them could.
    """
    clients = chat_clients()
    errors: list[AIUnavailable] = []
    for index, client in enumerate(clients):
        for attempt in range(2 if index == 0 else 1):
            if attempt:
                limited = bool(errors) and errors[-1].kind == "rate_limit"
                yield (
                    "status",
                    "Too many requests, retrying in a few seconds…"
                    if limited
                    else "Still working…",
                )
                if limited:
                    time.sleep(RATE_LIMIT_PAUSE)
            if (yield from _answer_once(client, user, conversation, message, channel, errors)):
                logger.info("Istiak AI answered via %s", label(client))
                return
            if errors and errors[-1].kind in ("unreachable", "context") and attempt == 0:
                break  # retrying a dead or overfull provider only wastes time
        if index + 1 < len(clients):
            logger.warning("Istiak AI: %s gave no answer, trying the fallback", label(client))
    # Offline only when nothing was reachable; otherwise name the real problem.
    kinds = [e.kind for e in errors]
    kind = (
        "unreachable"
        if kinds and all(k == "unreachable" for k in kinds)
        else next(
            (k for k in ("timeout", "rate_limit") if k in kinds),
            "error" if kinds else "unreachable",
        )
    )
    yield ("delta", reply_text(kind, message))


def _answer_once(client, user, conversation, message: str, channel: str, errors=None):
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
        logger.warning("Istiak AI %s unavailable (%s): %s", label(client), exc.kind, exc)
        if errors is not None:
            errors.append(exc)
    except Exception as exc:  # malformed stream, tool failure: degrade below
        logger.warning("Istiak AI answer failed: %s", type(exc).__name__)
    if settings.DEBUG and raw:
        logger.debug("Istiak AI raw model output: %r", "".join(raw))
    return emitted
