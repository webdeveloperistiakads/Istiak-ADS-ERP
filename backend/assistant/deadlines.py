"""Deterministic deadline phrases -> a real instant in the business timezone (Asia/Dhaka).

The model only quotes what the user said ("tomorrow by 3 PM"). The server turns that phrase
into a timestamp so relative dates never depend on model arithmetic or the server's timezone.
Returns None when no deadline is recognised.
"""

import datetime as dt
import re
from collections.abc import Callable

_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
_BN_DAYS = {"রবিবার": 6, "সোমবার": 0, "মঙ্গলবার": 1, "বুধবার": 2, "বৃহস্পতিবার": 3, "শুক্রবার": 4, "শনিবার": 5}
_PM_WORDS = ("বিকাল", "বিকেল", "দুপুর", "সন্ধ্যা", "রাত")
_AM_WORDS = ("সকাল", "ভোর")

_TOMORROW = re.compile(r"\btomorrow\b|\btmrw\b|আগামীকাল|আগামি কাল|\bকাল\b", re.I)
_DAY_AFTER = re.compile(r"day after tomorrow|পরশু", re.I)
_TODAY = re.compile(r"\btoday\b|\btonight\b|\beod\b|end of (the )?day|আজ", re.I)
_NEXT_WEEK = re.compile(r"\bnext week\b|আগামী সপ্তাহ|আগামি সপ্তাহ|পরের সপ্তাহ", re.I)
_IN_AMOUNT = re.compile(r"\bin\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)\b", re.I)
_WEEKDAY = re.compile(r"\b(?:(next|this|on)\s+)?(" + "|".join(WEEKDAYS) + r")\b", re.I)
_CLOCK = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\W|$)", re.I)
_CLOCK_24 = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)\b")
_BN_CLOCK = re.compile(r"(\d{1,2})(?::(\d{2}))?\s*(?:টা|টার|টায়)")


def _time_of_day(text: str) -> dt.time | None:
    m = _CLOCK.search(text)
    if m:
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
        meridiem = m.group(3).lower().replace(".", "")
        if not (1 <= hour <= 12):
            return None
        if meridiem == "pm" and hour != 12:
            hour += 12
        if meridiem == "am" and hour == 12:
            hour = 0
        return dt.time(hour, minute)
    m = _CLOCK_24.search(text)
    if m:
        return dt.time(int(m.group(1)), int(m.group(2)))
    m = _BN_CLOCK.search(text)
    if m:
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
        if hour > 23:
            return None
        if any(w in text for w in _PM_WORDS) and hour < 12:
            hour += 12
        elif not any(w in text for w in _AM_WORDS) and hour in (1, 2, 3, 4, 5, 6):
            hour += 12  # "৩টা" with no qualifier means working hours, not 3 AM
        return dt.time(hour, minute)
    if re.search(r"\bnoon\b|দুপুর", text, re.I):
        return dt.time(12, 0)
    return None


def resolve_deadline(
    text: str | None,
    now_local: dt.datetime,
    *,
    default_time: dt.time = dt.time(18, 0),
    is_working_day: Callable[[dt.date], bool] | None = None,
) -> dt.datetime | None:
    """`now_local` must be timezone-aware in the business timezone. The result is too."""
    if not text or not str(text).strip():
        return None
    s = str(text).translate(_BN_DIGITS).strip()
    tz = now_local.tzinfo
    today = now_local.date()
    clock = _time_of_day(s)

    def at(day: dt.date, fallback: dt.time = default_time) -> dt.datetime:
        return dt.datetime.combine(day, clock or fallback, tzinfo=tz)

    m = _IN_AMOUNT.search(s)
    if m:
        amount, unit = float(m.group(1)), m.group(2).lower()
        if unit.startswith("d"):
            return at(today + dt.timedelta(days=int(amount)))
        delta = dt.timedelta(minutes=amount) if unit.startswith("m") else dt.timedelta(hours=amount)
        return (now_local + delta).replace(second=0, microsecond=0)
    if _DAY_AFTER.search(s):
        return at(today + dt.timedelta(days=2))
    if _TOMORROW.search(s):
        return at(today + dt.timedelta(days=1))
    if _NEXT_WEEK.search(s):
        days_to_sunday = (6 - today.weekday()) % 7 or 7  # BD work week starts on Sunday
        start = today + dt.timedelta(days=days_to_sunday)
        week = [start + dt.timedelta(days=i) for i in range(7)]
        working = [d for d in week if (is_working_day(d) if is_working_day else d.weekday() != 4)]
        return at((working or week)[-1])
    wd = _WEEKDAY.search(s)
    bn_wd = next((idx for name, idx in _BN_DAYS.items() if name in s), None)
    if wd or bn_wd is not None:
        target = WEEKDAYS.index(wd.group(2).lower()) if wd else bn_wd
        ahead = (target - today.weekday()) % 7
        is_next = bool(wd and (wd.group(1) or "").lower() == "next")
        if ahead == 0 and (is_next or (clock and clock <= now_local.time())):
            ahead = 7  # the first such weekday strictly after today
        return at(today + dt.timedelta(days=ahead))
    if _TODAY.search(s):
        return at(today)
    if clock:  # "by 3 PM": the next occurrence of that time
        candidate = at(today)
        return candidate if candidate > now_local else at(today + dt.timedelta(days=1))
    return None


def parse_local_iso(value, tz) -> dt.datetime | None:
    """Accept an ISO string from the model or the editor; naive values mean business time."""
    if not value or not isinstance(value, str):
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=tz)
    return parsed.astimezone(tz)
