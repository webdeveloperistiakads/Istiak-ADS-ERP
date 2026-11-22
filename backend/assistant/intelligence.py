"""AI-powered task and meeting intelligence for Iris.

Analyzes raw text or voice transcriptions, organizes them into professional,
structured items, detects clients, suggests priorities, and calculates optimal deadlines.
Safe fallbacks ensure instant responses even if the local LLM is offline.
"""

import datetime as dt
import json
import re

from django.conf import settings

from attendance.policy import business_today

URGENT_WORDS = {
    "urgent",
    "asap",
    "emergency",
    "critical",
    "crucial",
    "blocking",
    "immediately",
    "now",
    "today",
    "highest",
    "জরুরি",
    "জরুরী",
    "তাড়াতাড়ি",
    "আজকেই",
}
LOW_WORDS = {
    "minor",
    "low",
    "whenever",
    "someday",
    "optional",
    "trivial",
    "low priority",
    "পরে",
    "ধীরে",
}

CLIENT_PATTERNS = [
    re.compile(r"\[([A-Za-z0-9\u0980-\u09FF\s&'.-]{2,30})\]"),
    re.compile(
        r"(?:client|for client|brand|account)\s*[:\-]?\s*"
        r"([A-Za-z0-9\u0980-\u09FF&'.-]+(?:\s+[A-Za-z0-9\u0980-\u09FF&'.-]+){0,2})",
        re.IGNORECASE,
    ),
    re.compile(r"\bfor\s+([A-Z][A-Za-z0-9&'.-]+(?:\s+[A-Z][A-Za-z0-9&'.-]+){0,2})\b"),
]

STOP_WORDS = {
    "need",
    "want",
    "please",
    "urgent",
    "today",
    "tomorrow",
    "asap",
    "task",
    "project",
    "campaign",
    "design",
    "meeting",
    "review",
    "shoot",
    "video",
    "post",
    "ads",
    "facebook",
    "google",
    "and",
    "or",
    "with",
    "the",
    "a",
    "an",
    "is",
    "for",
    "to",
    "by",
    "in",
    "on",
}


def _detect_client(text: str) -> str:
    for pattern in CLIENT_PATTERNS:
        match = pattern.search(text)
        if match:
            words = match.group(1).strip().split()
            valid_words = []
            for w in words:
                clean_w = w.strip(".,;:!?()[]")
                if clean_w.lower() in STOP_WORDS and valid_words:
                    break
                if clean_w.lower() not in STOP_WORDS:
                    valid_words.append(clean_w)
            if valid_words:
                candidate = " ".join(valid_words)
                if len(candidate) >= 2:
                    return candidate[:80]
    return ""


def heuristic_optimize_task(
    title: str,
    note: str = "",
    client: str = "",
    priority: str = "medium",
    bucket: str = "today",
    due: str | None = None,
) -> dict:
    """Intelligent rule-based parser that structures tasks without requiring the LLM."""
    combined = f"{title} {note}".strip()
    words = set(re.findall(r"\b[\w\u0980-\u09FF]+\b", combined.lower()))

    # 1. Client detection
    detected_client = client.strip() or _detect_client(combined)

    # 2. Priority detection
    inferred_priority = priority
    if any(w in words for w in URGENT_WORDS):
        inferred_priority = "high"
    elif any(w in words for w in LOW_WORDS):
        inferred_priority = "low"

    # 3. Clean Title
    clean_title = " ".join(title.split())
    # Strip leading/trailing bullet or dash
    clean_title = re.sub(r"^[-*•\d\.\s]+", "", clean_title).strip()
    if clean_title:
        clean_title = clean_title[0].upper() + clean_title[1:]
    clean_title = clean_title.rstrip(".,;:")
    if not clean_title:
        clean_title = "Untitled Task"
    clean_title = clean_title[:150]

    # 4. Clean Note / Agenda
    clean_note = note.strip()
    if clean_note and not clean_note.startswith(("-", "•", "1.")):
        # Split into readable sentences or bullet points if multi-sentence
        sentences = [s.strip() for s in re.split(r"(?<=[.!?।])\s+", clean_note) if s.strip()]
        if len(sentences) > 1:
            clean_note = "\n".join(f"• {s}" for s in sentences)
    clean_note = clean_note[:1000]

    # 5. Suggested Deadline
    today = business_today()
    if inferred_priority == "high" or "today" in words or "আজকেই" in words:
        suggested_days = 0
        inferred_bucket = "today"
        recommended_due = today
        explanation = "Detected urgent priority; recommended completion today."
    elif inferred_priority == "low":
        suggested_days = 3
        inferred_bucket = "upcoming"
        recommended_due = today + dt.timedelta(days=suggested_days)
        explanation = "Low priority task; scheduled with a relaxed 3-day buffer."
    else:
        # Medium
        suggested_days = 1 if bucket == "today" else 2
        inferred_bucket = bucket if bucket in ("today", "upcoming") else "upcoming"
        recommended_due = today + (
            dt.timedelta(days=0)
            if inferred_bucket == "today"
            else dt.timedelta(days=suggested_days)
        )
        explanation = (
            f"Organized task and set recommended deadline ({recommended_due.isoformat()})."
        )

    # If client was explicitly found, acknowledge it
    if detected_client and not client:
        explanation += f" Detected client '{detected_client}'."

    return {
        "title": clean_title,
        "client": detected_client,
        "note": clean_note,
        "priority": inferred_priority,
        "bucket": inferred_bucket,
        "suggestedDays": suggested_days,
        "recommendedDue": recommended_due.isoformat(),
        "explanation": explanation,
    }


def optimize_task(
    title: str,
    note: str = "",
    client: str = "",
    priority: str = "medium",
    bucket: str = "today",
    due: str | None = None,
) -> dict:
    """Optimize task using local LLM with fallback to heuristic parser."""
    heuristic_result = heuristic_optimize_task(
        title=title,
        note=note,
        client=client,
        priority=priority,
        bucket=bucket,
        due=due,
    )

    if not getattr(settings, "AI_BASE_URL", ""):
        return heuristic_result

    try:
        from ai.client import get_client

        today = business_today()
        prompt = (
            f"Analyze this ERP employee task and optimize it:\n"
            f"Title: {title}\n"
            f"Note: {note}\n"
            f"Client: {client}\n"
            f"Priority: {priority}\n"
            f"Current Date: {today.isoformat()}\n"
        )
        system = (
            "You are Iris, the AI workspace intelligence assistant for Istiak Ads ERP. "
            "Analyze raw task input and return a single valid JSON object with these keys:\n"
            "{\n"
            '  "title": "Clear, concise, professional action title (max 150 chars)",\n'
            '  "client": "Client name if mentioned or existing, else empty string",\n'
            '  "note": "Structured details or bullet points with key deliverables",\n'
            '  "priority": "low" | "medium" | "high",\n'
            '  "bucket": "today" | "upcoming",\n'
            '  "suggestedDays": integer days for deadline (0 for today, 1-7 for upcoming),\n'
            '  "explanation": "Short sentence explaining why deadline and structure suggested"\n'
            "}\n"
            "Rules:\n"
            "- Output JSON ONLY. No markdown ticks, no preamble.\n"
            "- If urgent/asap, priority='high', bucket='today', suggestedDays=0.\n"
            "- Keep language matching user's input (English or Bengali)."
        )
        client_instance = get_client(timeout=min(2.5, getattr(settings, "AI_TIMEOUT", 10.0)))
        raw_reply = client_instance.complete(system, prompt).strip()
        # Strip potential markdown formatting ```json ... ```
        if "```" in raw_reply:
            raw_reply = re.sub(r"^```(?:json)?\s*", "", raw_reply)
            raw_reply = re.sub(r"\s*```$", "", raw_reply)
        data = json.loads(raw_reply)
        if isinstance(data, dict) and data.get("title"):
            p = (
                data.get("priority")
                if data.get("priority") in ("low", "medium", "high")
                else heuristic_result["priority"]
            )
            b = (
                data.get("bucket")
                if data.get("bucket") in ("today", "upcoming")
                else heuristic_result["bucket"]
            )
            days = data.get("suggestedDays", heuristic_result["suggestedDays"])
            try:
                days = int(days)
            except (ValueError, TypeError):
                days = heuristic_result["suggestedDays"]
            days = max(0, min(14, days))
            rec_due = (
                today if b == "today" or days == 0 else today + dt.timedelta(days=max(1, days))
            )
            return {
                "title": str(data["title"]).strip()[:150],
                "client": str(data.get("client") or heuristic_result["client"]).strip()[:80],
                "note": str(data.get("note") or heuristic_result["note"]).strip()[:1000],
                "priority": p,
                "bucket": "today" if rec_due == today else "upcoming",
                "suggestedDays": days,
                "recommendedDue": rec_due.isoformat(),
                "explanation": str(
                    data.get("explanation") or heuristic_result["explanation"]
                ).strip(),
            }
    except Exception:
        pass

    return heuristic_result


def heuristic_optimize_meeting(
    title: str,
    note: str = "",
    date: str | None = None,
    start_time: str | None = None,
    end_time: str | None = None,
) -> dict:
    """Intelligent rule-based organizer for meeting agenda and structure."""
    clean_title = " ".join(title.split()).strip()
    if clean_title:
        clean_title = clean_title[0].upper() + clean_title[1:]
    clean_title = clean_title.rstrip(".,;:")[:200]
    if not clean_title:
        clean_title = "Team Discussion"

    clean_note = note.strip()
    if clean_note:
        lines = [line.strip() for line in clean_note.splitlines() if line.strip()]
        if len(lines) > 1 and not lines[0].startswith(("-", "•", "1.")):
            clean_note = "\n".join(f"• {line}" for line in lines)
        elif len(lines) == 1 and not clean_note.startswith(("-", "•")):
            # If multiple sentences, split
            sentences = [s.strip() for s in re.split(r"(?<=[.!?।])\s+", clean_note) if s.strip()]
            if len(sentences) > 1:
                clean_note = "\n".join(f"• {s}" for s in sentences)
            else:
                clean_note = f"• Objective: {clean_note}"
    else:
        clean_note = (
            "• Key discussion topics\n• Decisions and action items\n• Next steps and owners"
        )

    clean_note = clean_note[:1000]

    # Calculate or recommend duration
    duration = 30
    if (
        len(clean_note) > 200
        or "strategy" in clean_title.lower()
        or "review" in clean_title.lower()
    ):
        duration = 45
    elif (
        "standup" in clean_title.lower()
        or "quick" in clean_title.lower()
        or "sync" in clean_title.lower()
    ):
        duration = 15

    return {
        "title": clean_title,
        "note": clean_note,
        "suggestedDurationMinutes": duration,
        "explanation": (
            f"Organized meeting title and structured agenda items ({duration} min recommended)."
        ),
    }


def optimize_meeting(
    title: str,
    note: str = "",
    date: str | None = None,
    start_time: str | None = None,
    end_time: str | None = None,
) -> dict:
    """Optimize meeting using local LLM with fallback to heuristic parser."""
    heuristic_result = heuristic_optimize_meeting(
        title=title,
        note=note,
        date=date,
        start_time=start_time,
        end_time=end_time,
    )

    if not getattr(settings, "AI_BASE_URL", ""):
        return heuristic_result

    try:
        from ai.client import get_client

        prompt = (
            f"Analyze this meeting input and structure it professionally:\n"
            f"Title: {title}\n"
            f"Note/Agenda: {note}\n"
        )
        system = (
            "You are Iris, the AI workspace intelligence assistant for Istiak Ads ERP. "
            "Analyze raw meeting input and return a single valid JSON object with these keys:\n"
            "{\n"
            '  "title": "Clear, professional meeting title with purpose (max 200 chars)",\n'
            '  "note": "Bulleted agenda and key discussion objectives",\n'
            '  "suggestedDurationMinutes": integer (15, 30, 45, or 60),\n'
            '  "explanation": "One short sentence explaining the recommended structure"\n'
            "}\n"
            "Rules:\n"
            "- Output JSON ONLY. No markdown ticks, no preamble.\n"
            "- Keep language matching user's input (English or Bengali)."
        )
        client_instance = get_client(timeout=min(2.5, getattr(settings, "AI_TIMEOUT", 10.0)))
        raw_reply = client_instance.complete(system, prompt).strip()
        if "```" in raw_reply:
            raw_reply = re.sub(r"^```(?:json)?\s*", "", raw_reply)
            raw_reply = re.sub(r"\s*```$", "", raw_reply)
        data = json.loads(raw_reply)
        if isinstance(data, dict) and data.get("title"):
            dur = data.get(
                "suggestedDurationMinutes", heuristic_result["suggestedDurationMinutes"]
            )
            try:
                dur = int(dur)
            except (ValueError, TypeError):
                dur = 30
            return {
                "title": str(data["title"]).strip()[:200],
                "note": str(data.get("note") or heuristic_result["note"]).strip()[:1000],
                "suggestedDurationMinutes": dur,
                "explanation": str(
                    data.get("explanation") or heuristic_result["explanation"]
                ).strip(),
            }
    except Exception:
        pass

    return heuristic_result
