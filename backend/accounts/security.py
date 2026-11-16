"""Password rules, keyed identifier hashing and the durable login lockout."""

import hashlib
import hmac
import math
import re
from dataclasses import dataclass
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.utils import timezone

from accounts.models import AuthLockout, LoginAttempt

MAX_FAILURES = 5
LOCK_MINUTES = 15
IP_LIMIT_PER_MINUTE = 10

# Same rules as frontend/src/lib/auth/password-rules.ts.
PASSWORD_RULES = [
    (lambda p: len(p) >= 8, "Use at least 8 characters."),
    (lambda p: re.search(r"[A-Z]", p) is not None, "Add an uppercase letter."),
    (lambda p: re.search(r"\d", p) is not None, "Add a number."),
    (lambda p: re.search(r"[^A-Za-z0-9\s]", p) is not None, "Add a symbol."),
]

_dummy_hash: str | None = None


def password_problems(password: str) -> list[str]:
    return [message for test, message in PASSWORD_RULES if not test(password)]


def _hmac_key() -> bytes:
    key = settings.IDENTIFIER_HMAC_KEY or f"identifier:{settings.SECRET_KEY}"
    return key.encode()


def keyed_hash(value: str) -> str:
    return hmac.new(_hmac_key(), value.encode(), hashlib.sha256).hexdigest()


def burn_password_check(password: str) -> None:
    """Spend the same hashing time as a real check, for unknown/disabled accounts."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = make_password("dummy-password-for-timing")
    check_password(password, _dummy_hash)


def client_ip(request) -> str:
    return request.META.get("REMOTE_ADDR", "") or "unknown"


def ip_attempts_last_minute(ip_hmac: str) -> int:
    since = timezone.now() - timedelta(minutes=1)
    return LoginAttempt.objects.filter(ip_hmac=ip_hmac, occurred_at__gte=since).count()


def record_attempt(*, request, user, identifier_hmac, ip_hmac, stage, succeeded) -> None:
    LoginAttempt.objects.create(
        company_id=getattr(user, "company_id", None),
        user=user,
        identifier_hmac=identifier_hmac,
        ip_hmac=ip_hmac,
        stage=stage,
        succeeded=succeeded,
        request_id=getattr(request, "request_id", None),
        occurred_at=timezone.now(),
    )


@dataclass
class LockState:
    locked: bool
    locked_minutes: int = 0
    attempts_left: int = MAX_FAILURES


def _minutes_left(locked_until) -> int:
    return max(1, math.ceil((locked_until - timezone.now()).total_seconds() / 60))


def check_and_count(identifier_hmac: str, stage: str, *, succeeded_fn) -> tuple[LockState, object]:
    """Serialize one attempt for an identifier.

    `succeeded_fn()` runs the credential check and returns (ok, user). It is not called while
    the identifier is locked, so correct credentials never bypass a lock.
    """
    with transaction.atomic():
        row, _ = AuthLockout.objects.select_for_update().get_or_create(
            identifier_hmac=identifier_hmac, stage=stage
        )
        now = timezone.now()
        if row.locked_until and row.locked_until > now:
            return LockState(locked=True, locked_minutes=_minutes_left(row.locked_until)), None
        if row.locked_until and row.locked_until <= now:
            row.failed_count, row.locked_until = 0, None

        ok, user = succeeded_fn()
        if user is not None and row.user_id is None:
            row.user, row.company_id = user, user.company_id
        if ok:
            row.failed_count, row.locked_until = 0, None
            row.save()
            return LockState(locked=False), user

        row.failed_count += 1
        if row.failed_count >= MAX_FAILURES:
            row.locked_until = now + timedelta(minutes=LOCK_MINUTES)
            row.save()
            return LockState(locked=True, locked_minutes=LOCK_MINUTES), None
        row.save()
        return LockState(locked=False, attempts_left=MAX_FAILURES - row.failed_count), None
