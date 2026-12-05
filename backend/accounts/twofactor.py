"""TOTP (pyotp, Google Authenticator compatible) and reusable, expiring backup codes."""

import json
import re
import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pyotp
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.utils import timezone

from accounts.crypto import decrypt, encrypt
from accounts.models import BackupCode, BackupCodeGeneration, TotpCredential, User
from core.audit import record_audit

ISSUER = "Istiak Ads"
STEP_SECONDS = 30
VALID_WINDOW = 1  # accept one 30-second step of clock skew either side
SETUP_MINUTES = 10
CODE_COUNT = 8
BACKUP_CODE_YEARS = 5
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I
DISPLAY_KEY = "backup_codes_display"

TOTP_RE = re.compile(r"^\d{6}$")
BACKUP_RE = re.compile(r"^[A-Z0-9]{4}-[A-Z0-9]{4}$")


def normalize_code(code: str) -> str:
    return (code or "").strip().upper()


def is_code_shape(code: str, *, allow_backup: bool) -> bool:
    return bool(TOTP_RE.match(code) or (allow_backup and BACKUP_RE.match(code)))


# --- TOTP ---------------------------------------------------------------------------------


def credential_for(user) -> TotpCredential | None:
    return TotpCredential.all_companies.filter(user=user).first()


def two_factor_enabled() -> bool:
    """Company-wide switch (TWO_FACTOR_ENABLED). Off: password-only sign-in and step-up."""
    return settings.TWO_FACTOR_ENABLED


def has_confirmed_totp(user) -> bool:
    cred = credential_for(user)
    return bool(cred and cred.confirmed_at and cred.secret_encrypted)


def otpauth_uri(user, secret: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=user.username, issuer_name=ISSUER)


def group_key(secret: str) -> str:
    return " ".join(secret[i : i + 4] for i in range(0, len(secret), 4))


def pending_secret(user) -> str:
    """The setup secret for this user, creating a fresh one if missing or expired."""
    now = timezone.now()
    with transaction.atomic():
        cred, _ = TotpCredential.all_companies.select_for_update().get_or_create(
            user=user, defaults={"company_id": user.company_id}
        )
        if (
            cred.pending_secret_encrypted
            and cred.pending_expires_at
            and cred.pending_expires_at > now
        ):
            return decrypt(cred.pending_secret_encrypted)
        secret = pyotp.random_base32(length=32)
        cred.pending_secret_encrypted = encrypt(secret)
        cred.pending_expires_at = now + timedelta(minutes=SETUP_MINUTES)
        cred.save()
        return secret


def begin_reprovisioning(user) -> str | None:
    """Start a fresh pending TOTP secret for an authenticator move.

    The confirmed secret is left untouched: `confirm_setup` replaces it only after the
    user proves the new authenticator with a real TOTP code. Returns None if no confirmed
    authenticator exists (an admin reset may have removed it between the check and here).
    """

    now = timezone.now()
    with transaction.atomic():
        cred = TotpCredential.all_companies.select_for_update().filter(user=user).first()
        if cred is None or not cred.confirmed_at or not cred.secret_encrypted:
            return None
        secret = pyotp.random_base32(length=32)
        cred.pending_secret_encrypted = encrypt(secret)
        cred.pending_expires_at = now + timedelta(minutes=SETUP_MINUTES)
        cred.save(update_fields=["pending_secret_encrypted", "pending_expires_at", "updated_at"])
        return secret


def _matching_step(secret: str, code: str) -> int | None:
    totp = pyotp.TOTP(secret)
    now_step = int(time.time()) // STEP_SECONDS
    for step in range(now_step - VALID_WINDOW, now_step + VALID_WINDOW + 1):
        if secrets.compare_digest(totp.generate_otp(step), code):
            return step
    return None


def confirm_setup(user, code: str) -> bool:
    """Setup accepts TOTP only, checked against the pending secret."""
    with transaction.atomic():
        cred = TotpCredential.all_companies.select_for_update().filter(user=user).first()
        if not cred or not cred.pending_secret_encrypted or not TOTP_RE.match(code):
            return False
        if cred.pending_expires_at is None or cred.pending_expires_at <= timezone.now():
            return False
        secret = decrypt(cred.pending_secret_encrypted)
        step = _matching_step(secret, code)
        if step is None:
            return False
        cred.secret_encrypted = encrypt(secret)
        cred.pending_secret_encrypted = ""
        cred.pending_expires_at = None
        cred.confirmed_at = timezone.now()
        cred.last_used_step = step
        cred.version += 1
        cred.save()
        return True


def verify_totp(user, code: str) -> bool:
    """Check a TOTP against the confirmed secret; a code's time step is accepted only once."""
    with transaction.atomic():
        cred = TotpCredential.all_companies.select_for_update().filter(user=user).first()
        if not cred or not cred.confirmed_at or not cred.secret_encrypted:
            return False
        step = _matching_step(decrypt(cred.secret_encrypted), code)
        if step is None or (cred.last_used_step is not None and step <= cred.last_used_step):
            return False
        cred.last_used_step = step
        cred.save(update_fields=["last_used_step", "updated_at"])
        return True


def set_confirmed_secret(user, secret: str) -> None:
    """Install a known, already-confirmed secret (seed_demo only)."""
    TotpCredential.all_companies.update_or_create(
        user=user,
        defaults={
            "company_id": user.company_id,
            "secret_encrypted": encrypt(secret),
            "pending_secret_encrypted": "",
            "pending_expires_at": None,
            "confirmed_at": timezone.now(),
            "last_used_step": None,
        },
    )


def remove_totp(user) -> None:
    TotpCredential.all_companies.filter(user=user).delete()


# --- backup codes ---------------------------------------------------------------------------

# One set of eight per user. A code can be used again and again until the set expires,
# BACKUP_CODE_YEARS calendar years after `issued_at`, or until the set is replaced.
# `BackupCode.used_at` was written when codes were one-use: such a code stays dead.


def _new_code() -> str:
    chars = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    return f"{chars[:4]}-{chars[4:]}"


def backup_codes_expire_at(issued_at: datetime) -> datetime:
    """The first instant the set no longer works: same local date and time five years on.

    Counted on the business calendar. A set issued on 29 February expires on 28 February.
    """
    local = issued_at.astimezone(ZoneInfo(settings.BUSINESS_TIME_ZONE))
    year = local.year + BACKUP_CODE_YEARS
    try:
        expires = local.replace(year=year)
    except ValueError:
        expires = local.replace(year=year, day=28)
    return expires.astimezone(UTC)


def lock_backup_codes(user) -> None:
    """Serialize everything that checks or replaces one user's codes, until the transaction ends.

    The lock is on the user row because it exists even when the user has no set yet.
    NO KEY UPDATE leaves inserts that merely reference the user (audit, attempts) unblocked.
    """
    User.objects.select_for_update(no_key=True).values_list("pk", flat=True).get(pk=user.pk)


def current_generation(user) -> BackupCodeGeneration | None:
    """The newest set, unless it was revoked. An older set is never current again."""
    newest = BackupCodeGeneration.all_companies.filter(user=user).order_by("-pk").first()
    return newest if newest and newest.invalidated_at is None else None


def backup_code_status(user) -> tuple[int, datetime | None, bool]:
    """(codes that work now, expiry of the current set or None, whether it has expired)."""
    generation = current_generation(user)
    if generation is None:
        return 0, None, False
    expires_at = backup_codes_expire_at(generation.issued_at)
    if timezone.now() >= expires_at:
        return 0, expires_at, True
    usable = BackupCode.all_companies.filter(
        user=user, generation=generation, used_at__isnull=True
    ).count()
    return usable, expires_at, False


def issue_backup_codes(user) -> list[str]:
    """Replace the user's codes with a new generation of eight. Returns the raw codes once."""
    codes: list[str] = []
    while len(codes) < CODE_COUNT:
        code = _new_code()
        if code not in codes:
            codes.append(code)
    with transaction.atomic():
        invalidate_backup_codes(user)  # takes the lock, held until the new set is committed
        generation = BackupCodeGeneration.all_companies.create(
            company_id=user.company_id,
            user=user,
            generation_uuid=uuid.uuid4(),
            issued_at=timezone.now(),
        )
        BackupCode.all_companies.bulk_create(
            BackupCode(
                company_id=user.company_id,
                generation=generation,
                user=user,
                position=position,
                code_hash=make_password(code),
            )
            for position, code in enumerate(codes, start=1)
        )
    return codes


def use_backup_code(request, code: str, *, context: str) -> bool:
    """Accept a code of the signed-in user's current, unexpired set, and audit the use.

    Nothing is consumed and the expiry does not move. The audit row names the set, never the code.
    """
    if not BACKUP_RE.match(code):
        return False
    user = request.user
    with transaction.atomic():
        lock_backup_codes(user)
        generation = current_generation(user)
        if generation is None:
            return False
        if timezone.now() >= backup_codes_expire_at(generation.issued_at):
            return False
        candidates = BackupCode.all_companies.filter(
            user=user, generation=generation, used_at__isnull=True
        )
        if not any(check_password(code, candidate.code_hash) for candidate in candidates):
            return False
        record_audit(
            request,
            action="credentials.backup_code_used",
            subject_type="user",
            subject_public_id=user.username,
            metadata={"context": context, "setId": str(generation.generation_uuid)},
        )
    return True


def invalidate_backup_codes(user) -> None:
    with transaction.atomic():
        lock_backup_codes(user)
        BackupCodeGeneration.all_companies.filter(user=user, invalidated_at__isnull=True).update(
            invalidated_at=timezone.now()
        )


def verify_second_factor(request, code: str, *, context: str) -> bool:
    """TOTP or a backup code (shared by sign-in verify and reauthentication)."""
    if TOTP_RE.match(code):
        return verify_totp(request.user, code)
    return use_backup_code(request, code, context=context)


# --- one-time display ------------------------------------------------------------------------


def stash_display(session, codes: list[str]) -> None:
    """Hold freshly issued codes, encrypted, in the session until the first GET shows them."""
    session[DISPLAY_KEY] = encrypt(json.dumps(codes))


def pop_display(session) -> list[str] | None:
    token = session.pop(DISPLAY_KEY, None)
    return json.loads(decrypt(token)) if token else None


def step_after_password(user) -> str:
    """Temporary password first; then 2FA setup if none is confirmed yet; otherwise verify.

    With 2-step sign-in turned off, the password is enough.
    """
    from accounts.models import AuthStep

    if user.must_change_password:
        return AuthStep.NEW_PASSWORD
    if not two_factor_enabled():
        return AuthStep.DONE
    if has_confirmed_totp(user):
        return AuthStep.VERIFY
    return AuthStep.TWO_FACTOR_SETUP
