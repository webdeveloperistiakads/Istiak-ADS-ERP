"""Intent detection for Istiak AI messages (Section 6.1).

Decides whether the user intends to create/assign new tasks (task_create) or
has another query (questions, attendance, summarize, payroll, general talk).
"""

import re

from ai.client import get_client

TASK_KEYWORDS = [
    r"\btasks?\b",
    r"\btodo\b",
    r"\bto-do\b",
    r"\bassign\b",
    r"\bcreate task\b",
    r"\badd task\b",
    r"\btoday's tasks?\b",
    r"\bmy tasks?\b",
    r"টাস্ক",
    r"কাজ",
    r"দায়িত্ব",
    r"অ্যাসাইন",
]

LOOKUP_OR_QUESTION_PATTERNS = [
    r"^(what|which|how many|show|list|summarize|tell me|explain)\b",
    r"\b(what are my|how many leave|how many tasks|which tasks need)\b",
    r"\b(কে কে|কয়টি|কয়টা|কি কি|কী কী|সারসংক্ষেপ|তালিকা)\b",
    r"\?$",
]


def detect_intent(message: str) -> str:
    """Classifies user message intent into 'task_create' or 'other'.

    Uses cheap heuristics first; falls back to LLM classification when ambiguous.
    """
    clean = message.strip()
    if not clean:
        return "other"

    lower = clean.lower()

    # If it is clearly asking a question / summary about existing data
    has_lookup = any(re.search(pat, lower, re.IGNORECASE) for pat in LOOKUP_OR_QUESTION_PATTERNS)
    # Check for bulleted or numbered items (e.g. "1. Fix ... 2. Build ...")
    has_list = bool(re.search(r"(?m)^\s*(?:\d+[\.\)]|[-*•])\s+\S+", clean)) or bool(
        re.search(r"(?:\b|:\s*)\d+[\.\)]\s+\S+", clean)
    )

    has_task_kw = any(re.search(kw, lower, re.IGNORECASE) for kw in TASK_KEYWORDS)

    # Obvious creation indicators
    has_assign_phrase = bool(
        re.search(
            r"(\bassign\b|^tasks?\s*:|'s tasks?|'s task for today|@\w+"
            r"|কাজ দাও|টাস্ক দাও|টাস্ক তৈরি|assign to)",
            lower,
            re.IGNORECASE,
        )
    )

    if has_task_kw and (has_list or has_assign_phrase) and not (has_lookup and not has_list):
        return "task_create"

    # If it has lookup phrasing and no list/assignment instruction, it's 'other'
    if has_lookup and not has_assign_phrase and not has_list:
        return "other"

    # If it mentions task keyword plus some action verb
    if has_task_kw and any(
        w in lower for w in ("create", "add", "make", "new", "বানাও", "তৈরি", "যুক্ত", "দাও")
    ):
        return "task_create"

    # If not even task keywords exist, it is 'other'
    if not has_task_kw and not has_assign_phrase:
        return "other"

    # Ambiguous: ask LLM to classify quickly
    try:
        client = get_client(timeout=5.0)
        system = (
            "You are an intent classifier for a workspace assistant. Determine if the user wants "
            "to create, assign, or add NEW tasks (reply 'task_create') or if they are asking a "
            "question, requesting a summary/report, or discussing existing data (reply 'other'). "
            "Reply ONLY with 'task_create' or 'other'."
        )
        reply = client.complete(system, clean).strip().lower()
        if "task_create" in reply:
            return "task_create"
        return "other"
    except Exception:
        # Fallback heuristic
        return "task_create" if (has_task_kw and (has_list or has_assign_phrase)) else "other"
