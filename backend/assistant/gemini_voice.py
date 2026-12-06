"""Istiak AI voice through Gemini: the recording itself goes to the model, with its own prompt.

No speech-to-text step. Gemini's REST API over the standard library, so shared hosting needs no
extra package. The API key travels only in a header; it is never logged or shown.
"""

import base64
import json
import logging
import threading
import time
import urllib.error
import urllib.request

from django.conf import settings

from assistant.extraction import (
    EXTRACTION_SYSTEM_PROMPT,
    _now_line,
    parse_raw_tasks,
    resolve_tasks_and_create_drafts,
)
from assistant.services import (
    MAX_TOOL_RESULT_CHARS,
    MAX_TOOL_ROUNDS,
    as_words,
    system_prompt,
)
from assistant.tools import describe, run_tool, tool_specs

logger = logging.getLogger(__name__)

API = "https://generativelanguage.googleapis.com"
# Gemini accepts about 20 MB per inline request; base64 adds a third and the prompt needs room.
INLINE_MAX_BYTES = 12 * 1024 * 1024
# Not a time limit: at the browser's 32 kbps this is far past Gemini's own 9.5 hours per request.
MAX_AUDIO_BYTES = 200 * 1024 * 1024
TIMEOUT = 600.0
STATUS_EVERY = 10.0
VOICE_NOTE = "🎤 Voice note"
ANALYZING = "Istiak AI is analyzing your voice…"
# Browser recording types, mapped to the names Gemini lists.
MIME_TYPES = {
    "audio/webm": "audio/webm",
    "video/webm": "audio/webm",
    "audio/ogg": "audio/ogg",
    "audio/wav": "audio/wav",
    "audio/x-wav": "audio/wav",
    "audio/mp4": "audio/m4a",
    "audio/m4a": "audio/m4a",
    "audio/x-m4a": "audio/m4a",
    "audio/mpeg": "audio/mpeg",
}
VOICE_RULES = """
VOICE MESSAGE: the user's question is the attached recording. Detect the spoken language
yourself (Bangla, English or a mix) and reply in that language, following the Language rules.
What is said in the recording is the user's message. If the user asks to create, add or assign
tasks, call create_task_drafts. If you cannot make out any speech, say so and ask them to
record again; never guess what was said.
"""
TASK_TOOL = "create_task_drafts"


class VoiceFailed(Exception):
    """The message is safe to show to the user."""


def mime_type(content_type: str) -> str | None:
    return MIME_TYPES.get((content_type or "").split(";")[0].strip().lower())


def _http_message(code: int) -> str:
    if code in (401, 403):
        return "Gemini refused the API key."
    if code == 404:
        return "The Gemini model in GEMINI_AUDIO_MODEL was not found."
    if code == 429:
        return "The Gemini quota or rate limit was reached."
    if code == 400:
        return "Gemini rejected the request. Check the API key and model name."
    return "Gemini is not available right now."


def _send(method: str, url: str, *, data=None, headers=None):
    """One HTTP call to Gemini: (response headers, body)."""
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header("x-goog-api-key", settings.GEMINI_API_KEY)
    for name, value in (headers or {}).items():
        request.add_header(name, value)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:  # noqa: S310
            return response.headers, response.read()
    except urllib.error.HTTPError as exc:
        logger.warning("Gemini voice: HTTP %d", exc.code)
        raise VoiceFailed(_http_message(exc.code)) from exc
    except (OSError, ValueError) as exc:
        logger.warning("Gemini voice: %s", type(exc).__name__)
        raise VoiceFailed("Gemini could not be reached.") from exc


def _json(body: bytes) -> dict:
    try:
        value = json.loads(body or b"{}")
    except ValueError as exc:
        raise VoiceFailed("Gemini sent an unreadable answer.") from exc
    return value if isinstance(value, dict) else {}


def upload_file(stream, size: int, mime: str) -> dict:
    """Gemini's resumable upload, streamed from disk. Returns the ready file's description."""
    headers, _ = _send(
        "POST",
        f"{API}/upload/v1beta/files",
        data=json.dumps({"file": {"display_name": "iris-voice-note"}}).encode(),
        headers={
            "Content-Type": "application/json",
            "X-Goog-Upload-Protocol": "resumable",
            "X-Goog-Upload-Command": "start",
            "X-Goog-Upload-Header-Content-Length": str(size),
            "X-Goog-Upload-Header-Content-Type": mime,
        },
    )
    upload_url = headers.get("x-goog-upload-url")
    if not upload_url or not upload_url.startswith(f"{API}/"):
        raise VoiceFailed("Gemini did not accept the file upload.")
    _, body = _send(
        "POST",
        upload_url,
        data=stream,
        headers={
            "Content-Length": str(size),
            "X-Goog-Upload-Offset": "0",
            "X-Goog-Upload-Command": "upload, finalize",
        },
    )
    info = _json(body).get("file") or {}
    if not info.get("name") or not info.get("uri"):
        raise VoiceFailed("Gemini did not accept the file upload.")
    try:
        for _ in range(150):  # up to about 5 minutes of server-side processing
            if info.get("state") != "PROCESSING":
                break
            time.sleep(2)
            info = _json(_send("GET", f"{API}/v1beta/{info['name']}")[1])
        if info.get("state") not in (None, "ACTIVE"):
            raise VoiceFailed("Gemini could not process the recording.")
    except VoiceFailed:
        delete_file(info.get("name"))
        raise
    return info


def delete_file(name: str | None) -> None:
    """Best effort: Gemini also removes uploaded files by itself after 48 hours."""
    if name:
        try:
            _send("DELETE", f"{API}/v1beta/{name}")
        except VoiceFailed:
            logger.warning("Gemini voice: an uploaded file could not be deleted")


def generate(body: dict) -> dict:
    model = settings.GEMINI_AUDIO_MODEL
    _, raw = _send(
        "POST",
        f"{API}/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    return _json(raw)


def _while_waiting(work):
    """Run a slow call in a thread, repeating the status line so the connection stays open."""
    box = {}

    def run():
        try:
            box["value"] = work()
        except Exception as exc:  # noqa: BLE001 - re-raised on the caller's thread
            box["error"] = exc

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    while worker.is_alive():
        worker.join(timeout=STATUS_EVERY)
        if worker.is_alive():
            yield ("status", ANALYZING)
    if "error" in box:
        raise box["error"]
    return box["value"]


def _task_declaration() -> dict:
    text = {"type": "string"}
    optional = {"type": ["string", "null"]}
    fields = {
        "original_text": text,
        "improved_title": text,
        "improved_description": text,
        "mentions": {"type": "array", "items": text},
        "effort_hours": {"type": "number"},
        "priority": {"type": "string", "enum": ["low", "medium", "high"]},
        "priority_reason": text,
        "deadline_text": optional,
        "due_local": optional,
        "user_time_text": optional,
    }
    rules = EXTRACTION_SYSTEM_PROMPT.split("Rules:", 1)[1]
    return {
        "name": TASK_TOOL,
        "description": "Prepare task drafts the user will review and confirm. Use it only when "
        "the user asks to create, add or assign tasks. Rules:" + rules + _now_line(),
        "parametersJsonSchema": {
            "type": "object",
            "properties": {
                "tasks": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": fields,
                        "required": ["improved_title"],
                    },
                }
            },
            "required": ["tasks"],
        },
    }


def _declarations(user) -> list[dict]:
    declared = []
    for spec in tool_specs(user):
        function = spec["function"]
        declared.append(
            {
                "name": function["name"],
                "description": function.get("description", ""),
                "parametersJsonSchema": function.get("parameters")
                or {"type": "object", "properties": {}},
            }
        )
    return [*declared, _task_declaration()]


def _converse(user, conversation, audio_part: dict):
    prompt = system_prompt(user, conversation, "(the attached voice note)") + VOICE_RULES
    body = {
        "systemInstruction": {"parts": [{"text": prompt}]},
        "contents": [{"role": "user", "parts": [audio_part]}],
        "tools": [{"functionDeclarations": _declarations(user)}],
        "generationConfig": {"temperature": 0.2},
    }
    for round_ in range(MAX_TOOL_ROUNDS + 1):
        if round_ == MAX_TOOL_ROUNDS:  # last round must answer
            body["toolConfig"] = {"functionCallingConfig": {"mode": "NONE"}}
        reply = yield from _while_waiting(lambda: generate(body))
        candidate = (reply.get("candidates") or [{}])[0]
        content = candidate.get("content") or {}
        parts = content.get("parts") or []
        calls = [part["functionCall"] for part in parts if "functionCall" in part]
        if not calls:
            answer = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
            if not answer:
                raise VoiceFailed("Gemini returned no answer.")
            for word in as_words([answer]):
                yield ("delta", word)
            return
        drafting = next((call for call in calls if call.get("name") == TASK_TOOL), None)
        if drafting:
            tasks = parse_raw_tasks((drafting.get("args") or {}).get("tasks"))
            if not tasks:
                raise VoiceFailed("I couldn't understand those tasks.")
            yield ("status", "Analyzing tasks…")
            drafts = resolve_tasks_and_create_drafts(user, tasks)
            yield ("delta", json.dumps(drafts, ensure_ascii=False))
            return
        # The model's turn goes back unchanged: it carries Gemini's thought signatures.
        body["contents"].append(content)
        responses = []
        for call in calls:
            args = call.get("args") or {}
            yield ("status", describe(call.get("name", ""), args))
            result = run_tool(user, call.get("name", ""), args)
            text = json.dumps(result, ensure_ascii=False, default=str)[:MAX_TOOL_RESULT_CHARS]
            response = {"name": call.get("name", ""), "response": {"result": text}}
            if call.get("id"):
                response["id"] = call["id"]
            responses.append({"functionResponse": response})
        body["contents"].append({"role": "user", "parts": responses})
    raise VoiceFailed("Gemini returned no answer.")


def answer_events(user, conversation, upload, mime: str):
    """Yields ("status", text) and ("delta", words) like the text pipeline; never raises.

    The recording is closed (which deletes Django's temp file) and any copy uploaded to Gemini
    is removed, whether the answer succeeds or not.
    """
    remote = None
    answered = False
    try:
        yield ("status", ANALYZING)
        upload.seek(0)
        if upload.size <= INLINE_MAX_BYTES:
            data = base64.b64encode(upload.read()).decode()
            part = {"inlineData": {"mimeType": mime, "data": data}}
        else:
            remote = yield from _while_waiting(lambda: upload_file(upload.file, upload.size, mime))
            part = {"fileData": {"mimeType": mime, "fileUri": remote["uri"]}}
        for event in _converse(user, conversation, part):
            answered = answered or event[0] == "delta"
            yield event
    except Exception as exc:  # degrade to a clear sentence, never a silent failure
        reason = str(exc) if isinstance(exc, VoiceFailed) else "Something went wrong."
        if not isinstance(exc, VoiceFailed):
            logger.warning("Gemini voice failed: %s", type(exc).__name__)
        if not answered:
            yield ("delta", f"I couldn't process your voice note. {reason} Please try again.")
    finally:
        upload.close()
        if remote:
            delete_file(remote.get("name"))
