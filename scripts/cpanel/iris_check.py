"""Checks Iris from the server itself: effective settings, network, text and image replies.

Changes nothing. Sends only made-up test content to the provider: no ERP data. Prints the
provider address and model names, never the API key.
"""

import base64
import os
import socket
import struct
import zlib
from urllib.parse import urlsplit

import common

TIMEOUT = 120.0
ENV_KEYS = ("IRIS_", "AI_BASE_URL", "AI_MODEL", "AI_API_KEY", "AI_TIMEOUT")


def red_square(size: int = 64) -> bytes:
    """A plain red PNG, built here so no image file is needed."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    row = b"\x00" + b"\xe0\x10\x10" * size
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(row * size))
        + chunk(b"IEND", b"")
    )


def step():
    from_panel = sorted(name for name in os.environ if name.startswith(ENV_KEYS))
    common.setup_app()
    from ai.client import AIUnavailable, _resolve_base_url, get_client, get_vision_client
    from assistant.attachments import capabilities_status
    from django.conf import settings

    if from_panel:
        print("Set in the cPanel app's environment (these override .env):", ", ".join(from_panel))
    base = _resolve_base_url()
    parts = urlsplit(base)
    shown = f"{parts.scheme}://{parts.hostname}{f':{parts.port}' if parts.port else ''}{parts.path}"
    text_model = settings.IRIS_TEXT_MODEL or settings.AI_MODEL
    print("IRIS_ENABLED:            ", settings.IRIS_ENABLED)
    print("IRIS_LLM_PROVIDER:       ", settings.IRIS_LLM_PROVIDER)
    print("Provider address:        ", shown if base else "NOT SET")
    api_key = settings.IRIS_LLM_API_KEY or settings.AI_API_KEY
    print("API key:                 ", "set" if api_key.strip() else "NOT SET")
    print("Text model:              ", text_model or "NOT SET")
    print("Vision model:            ", settings.IRIS_VISION_MODEL or "NOT SET")
    print("IRIS_ATTACHMENTS_ENABLED:", settings.IRIS_ATTACHMENTS_ENABLED)
    caps = capabilities_status()
    print(f"Attach button:            images={caps['images']} videos={caps['videos']}")

    if not settings.IRIS_ENABLED:
        raise common.Abort("IRIS_ENABLED is false, so Iris answers 'offline'. Set it to true.")
    if not base or not parts.hostname:
        raise common.Abort("Set IRIS_LLM_BASE_URL to the provider address.")
    rehearsal = "ISTIAK_APP_ROOT" in os.environ  # a PC run, where a local model is real
    if parts.hostname in ("localhost", "127.0.0.1", "::1") and not rehearsal:
        raise common.Abort(
            "The address points at this web server itself, which runs no model. A model on your "
            "PC is not reachable from here."
        )
    port = parts.port or (443 if parts.scheme == "https" else 80)
    try:
        socket.create_connection((parts.hostname, port), timeout=15).close()
    except OSError as error:
        raise common.Abort(
            f"This server cannot connect to {parts.hostname}:{port} ({type(error).__name__}). "
            "Check the address, or ask the host to allow this outgoing connection."
        ) from None
    print(f"Network: connected to {parts.hostname}:{port}.")

    probe = {
        "type": "function",
        "function": {
            "name": "get_nothing",
            "description": "Unused test tool.",
            "parameters": {"type": "object", "properties": {}},
        },
    }
    try:
        # The same streamed call, with tools, that the chat screen makes.
        messages = [{"role": "user", "content": "Reply with the single word: ready"}]
        events = list(get_client(timeout=TIMEOUT).stream_chat(messages, [probe]))
    except AIUnavailable as reason:
        raise common.Abort(
            f"The text model call failed: {reason}. HTTP 401/403 = API key; HTTP 404 = address "
            "or model name; HTTP 429 = quota or billing."
        ) from None
    if not events:
        raise common.Abort("The text model returned an empty reply.")
    print("Text reply: OK.")

    if not settings.IRIS_ATTACHMENTS_ENABLED or not settings.IRIS_VISION_MODEL.strip():
        print("Images: off (set IRIS_ATTACHMENTS_ENABLED=true and IRIS_VISION_MODEL).")
        return
    image = [("image/png", base64.b64encode(red_square()).decode("ascii"))]
    try:
        answer = get_vision_client(timeout=TIMEOUT).vision_complete(
            "Answer briefly.", "Name the main colour of this image in English.", image
        )
    except AIUnavailable as reason:
        raise common.Abort(f"The vision model call failed: {reason}.") from None
    if "red" not in answer.lower():
        raise common.Abort("The vision model answered but did not see the red test image.")
    print("Image reply: OK (it saw the red test image).")


common.run(step)
