"""Backup codes: reusable for five calendar years, replaced atomically, never logged."""

import datetime as dt
import logging
import time
from types import SimpleNamespace

import pyotp
import pytest
from django.utils import timezone

from accounts import twofactor, views_2fa
from accounts.models import (
    AuthChallenge,
    AuthLockout,
    BackupCode,
    BackupCodeGeneration,
    LoginAttempt,
)
from core.models import AuditEvent
from tests.conftest import csrf_client, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

PASSWORD = "Test@Pass8"  # conftest.make_user
USED = "credentials.backup_code_used"
REGENERATE = "/api/v1/me/security/backup-codes/regenerate"
DHAKA = dt.timezone(dt.timedelta(hours=6))


def totp(secret: str, steps_ahead: int = 0) -> str:
    return pyotp.TOTP(secret).at(time.time() + 30 * steps_ahead)


@pytest.fixture
def member(company_a):
    """An employee with a confirmed authenticator and a fresh set of codes."""
    user = make_employee(company_a, "IA-1201", "codes.employee").user
    user.must_change_password = False
    user.credential_ready = True
    user.save()
    secret = pyotp.random_base32(length=32)
    twofactor.set_confirmed_secret(user, secret)
    return SimpleNamespace(user=user, secret=secret, codes=twofactor.issue_backup_codes(user))


def use(user, code) -> bool:
    return twofactor.use_backup_code(SimpleNamespace(user=user), code, context="test")


def sign_in_with(user, code):
    client = csrf_client()
    login = post(client, "/api/v1/auth/login", {"username": user.username, "password": PASSWORD})
    assert login.json()["authStep"] == "verify", login.content
    return client, post(client, "/api/v1/auth/verify", {"code": code})


def reauth(client, code, purpose="backup_codes", password=PASSWORD):
    body = {"currentPassword": password, "code": code, "purpose": purpose}
    return post(client, "/api/v1/auth/reauthenticate", body)


def granted_client(user):
    """A signed-in client already holding the one-use "backup_codes" grant."""
    client = signed_in(user)
    AuthChallenge.all_companies.filter(user=user).update(
        reauth_purpose="backup_codes", reauth_expires_at=timezone.now() + dt.timedelta(minutes=5)
    )
    return client


def generation_of(user):
    return twofactor.current_generation(user)


def backdate(user, issued_at):
    BackupCodeGeneration.all_companies.filter(pk=generation_of(user).pk).update(issued_at=issued_at)


def five_years_ago(margin: dt.timedelta):
    """An issue time whose set expires `margin` from now (negative: already expired)."""
    target = (timezone.now() + margin).astimezone(DHAKA)
    day = min(target.day, 28) if target.month == 2 else target.day
    return target.replace(year=target.year - 5, day=day)


# --- reuse ------------------------------------------------------------------------------------


def test_a_code_works_repeatedly_without_being_consumed_or_extended(member):
    generation = generation_of(member.user)
    for _ in range(3):
        _, response = sign_in_with(member.user, member.codes[0].lower())
        assert response.json()["authStep"] == "done", response.content
    client = signed_in(member.user)
    assert reauth(client, member.codes[0]).status_code == 204
    assert reauth(client, member.codes[0], "authenticator_move").status_code == 204

    after = generation_of(member.user)
    assert (after.pk, after.issued_at) == (generation.pk, generation.issued_at)
    assert not BackupCode.all_companies.filter(user=member.user, used_at__isnull=False).exists()
    assert twofactor.backup_code_status(member.user)[0] == 8
    contexts = list(
        AuditEvent.all_companies.filter(action=USED)
        .order_by("pk")
        .values_list("metadata__context", flat=True)
    )
    assert contexts == ["sign_in"] * 3 + ["reauth:backup_codes", "reauth:authenticator_move"]


def test_the_same_code_can_start_an_authenticator_move_again(member):
    for _ in range(2):
        client = signed_in(member.user)
        moved = post(client, "/api/v1/me/security/authenticator/move", {"code": member.codes[1]})
        assert moved.status_code == 200, moved.content
    assert (
        AuditEvent.all_companies.filter(action=USED, metadata__context="authenticator_move").count()
        == 2
    )


def test_raw_codes_stay_out_of_audit_attempts_storage_logs_and_later_responses(member, caplog):
    caplog.set_level(logging.DEBUG)
    client = granted_client(member.user)
    issued = post(client, REGENERATE).json()
    codes = issued["backupCodes"]
    signed, response = sign_in_with(member.user, codes[0])
    assert response.status_code == 200
    seen = [
        str(list(AuditEvent.all_companies.values())),
        str(list(LoginAttempt.objects.values())),
        str(list(AuthLockout.objects.values())),
        str(list(BackupCode.all_companies.values())),
        str(issued["data"]),
        response.content.decode(),
        signed.get("/api/v1/me").content.decode(),
        signed.get("/api/v1/auth/me").content.decode(),
        caplog.text,
    ]
    for code in codes + member.codes:
        for text in seen:
            assert code not in text and code.replace("-", "") not in text
    row = AuditEvent.all_companies.get(action=USED)
    assert row.metadata == {
        "context": "sign_in",
        "setId": str(generation_of(member.user).generation_uuid),
    }
    assert row.actor_user == member.user and row.subject_public_id == member.user.username
    assert all(c.code_hash.startswith("argon2") for c in BackupCode.all_companies.all())


# --- expiry -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("issued", "expires"),
    [
        (
            dt.datetime(2026, 3, 15, 9, 30, 12, 5, DHAKA),
            dt.datetime(2031, 3, 15, 9, 30, 12, 5, DHAKA),
        ),
        (dt.datetime(2027, 3, 1, 0, 0, tzinfo=DHAKA), dt.datetime(2032, 3, 1, 0, 0, tzinfo=DHAKA)),
        (
            dt.datetime(2028, 2, 29, 12, 0, tzinfo=DHAKA),
            dt.datetime(2033, 2, 28, 12, 0, tzinfo=DHAKA),
        ),
        # 29 February in Dhaka, still 28 February in UTC: the business calendar decides.
        (
            dt.datetime(2028, 2, 28, 20, 0, tzinfo=dt.UTC),
            dt.datetime(2033, 2, 27, 20, 0, tzinfo=dt.UTC),
        ),
    ],
)
def test_expiry_is_five_calendar_years_on_the_business_calendar(issued, expires):
    assert twofactor.backup_codes_expire_at(issued) == expires


def test_codes_work_until_the_expiry_instant_and_not_at_or_after_it(member, monkeypatch):
    issued = dt.datetime(2026, 12, 3, 12, 0, tzinfo=DHAKA)
    backdate(member.user, issued)
    expiry = dt.datetime(2031, 12, 3, 12, 0, tzinfo=DHAKA)
    tick = dt.timedelta(microseconds=1)
    for now, works, left in [
        (expiry - tick, True, 8),
        (expiry - tick, True, 8),
        (expiry, False, 0),
        (expiry + tick, False, 0),
        (expiry + dt.timedelta(days=4000), False, 0),
    ]:
        monkeypatch.setattr(timezone, "now", lambda now=now: now)
        assert use(member.user, member.codes[0]) is works, now
        assert twofactor.backup_code_status(member.user) == (left, expiry, not works)
    assert AuditEvent.all_companies.filter(action=USED).count() == 2


def test_an_expired_code_is_refused_everywhere_and_counts_toward_the_lock(member):
    backdate(member.user, five_years_ago(-dt.timedelta(minutes=1)))
    client, response = sign_in_with(member.user, member.codes[0])
    assert assert_error(response, 422, "invalid_code")["details"] == {"attemptsLeft": 4}
    signed = signed_in(member.user)
    assert_error(reauth(signed, member.codes[0]), 422, "invalid_code")
    assert_error(
        post(signed, "/api/v1/me/security/authenticator/move", {"code": member.codes[0]}),
        422,
        "invalid_code",
    )
    for _ in range(3):
        post(client, "/api/v1/auth/verify", {"code": member.codes[1]})
    assert_error(post(client, "/api/v1/auth/verify", {"code": member.codes[1]}), 423, "locked")
    assert not AuditEvent.all_companies.filter(action=USED).exists()
    # The authenticator itself is unaffected by an expired set.
    assert reauth(signed, totp(member.secret)).status_code == 204


def test_a_nearly_expired_set_still_signs_in(member):
    backdate(member.user, five_years_ago(dt.timedelta(days=2)))
    _, response = sign_in_with(member.user, member.codes[0])
    assert response.json()["authStep"] == "done"


# --- password and authenticator are unchanged -------------------------------------------------


def test_a_backup_code_never_replaces_the_password(member):
    client = signed_in(member.user)
    bad = reauth(client, member.codes[0], password="Wrong@Pass1")
    assert_error(bad, 422, "invalid_credentials")
    login = post(
        csrf_client(),
        "/api/v1/auth/login",
        {"username": member.user.username, "password": member.codes[0]},
    )
    assert_error(login, 422, "invalid_credentials")
    assert not AuditEvent.all_companies.filter(action=USED).exists()
    # A code alone, without the password step, reaches nothing.
    assert_error(
        post(csrf_client(), "/api/v1/auth/verify", {"code": member.codes[0]}),
        401,
        "unauthenticated",
    )


def test_totp_still_verifies_once_per_time_step_and_is_not_audited_as_a_backup_use(member):
    code = totp(member.secret)
    _, first = sign_in_with(member.user, code)
    assert first.json()["authStep"] == "done"
    _, replay = sign_in_with(member.user, code)
    assert_error(replay, 422, "invalid_code")
    assert not AuditEvent.all_companies.filter(action=USED).exists()


def test_another_users_code_is_refused(member, company_a):
    other = make_user(company_a, "codes.other")
    twofactor.issue_backup_codes(other)
    assert not use(other, member.codes[0])
    assert use(member.user, member.codes[0])


# --- regeneration -----------------------------------------------------------------------------


def test_regeneration_rejects_every_old_code_at_once(member):
    assert use(member.user, member.codes[0])
    client = signed_in(member.user)
    assert reauth(client, member.codes[0]).status_code == 204  # a backup code may re-authenticate
    response = post(client, REGENERATE)
    assert response.status_code == 200, response.content
    new = response.json()["backupCodes"]
    security = response.json()["data"]["security"]
    expires = twofactor.backup_codes_expire_at(generation_of(member.user).issued_at)
    assert security["backupCodesLeft"] == 8 and security["backupCodesExpired"] is False
    assert dt.datetime.fromisoformat(security["backupCodesExpireAt"]) == expires.replace(
        second=0, microsecond=0
    )
    assert security["backupCodesExpireAt"].endswith("+06:00")
    assert not any(use(member.user, code) for code in member.codes)
    assert use(member.user, new[0]) and use(member.user, new[0])
    assert (
        BackupCodeGeneration.all_companies.filter(
            user=member.user, invalidated_at__isnull=True
        ).count()
        == 1
    )


@pytest.mark.parametrize("purpose", ["totp", "backup"])
def test_regeneration_still_needs_password_and_second_factor(member, purpose):
    client = signed_in(member.user)
    assert_error(post(client, REGENERATE), 403, "forbidden")
    code = totp(member.secret) if purpose == "totp" else member.codes[0]
    assert_error(reauth(client, code, password="Wrong@Pass1"), 422, "invalid_credentials")
    assert_error(post(client, REGENERATE), 403, "forbidden")
    assert reauth(client, code).status_code == 204
    assert post(client, REGENERATE).status_code == 200
    assert_error(post(client, REGENERATE), 403, "forbidden")  # the grant is one-use


def assert_old_set_survived(member, before):
    assert generation_of(member.user).pk == before.pk
    assert BackupCodeGeneration.all_companies.filter(user=member.user).count() == 1
    assert use(member.user, member.codes[0])


def explode(*args, **kwargs):
    raise RuntimeError("injected failure")


@pytest.mark.parametrize(
    "target",
    [
        "accounts.twofactor.BackupCode.all_companies.bulk_create",  # while writing the new set
        "accounts.views_2fa._use_reauth",  # after the new set is written
        "dashboards.services.my_data",  # while building the response
    ],
)
def test_a_failed_regeneration_keeps_the_old_set_and_the_grant(member, monkeypatch, target):
    before = generation_of(member.user)
    client = granted_client(member.user)
    with monkeypatch.context() as patch:
        patch.setattr(target, explode)
        failed = post(client, REGENERATE)
    assert failed.status_code == 500 and "backupCodes" not in failed.content.decode()
    assert_old_set_survived(member, before)
    assert post(client, REGENERATE).status_code == 200


@pytest.mark.parametrize("step", ["two_factor_setup", "backup_codes"])
def test_a_failed_issue_during_setup_keeps_the_old_set(member, monkeypatch, step):
    before = generation_of(member.user)
    client = signed_in(member.user, step=step)
    if step == "two_factor_setup":
        secret = client.get("/api/v1/auth/two-factor/setup").json()["setupKey"].replace(" ", "")
        url, code = "/api/v1/auth/two-factor/confirm", totp(secret)
    else:
        url, code = "/api/v1/auth/backup-codes/reissue", totp(member.secret)
    monkeypatch.setattr(twofactor, "stash_display", explode)
    assert post(client, url, {"code": code}).status_code == 500
    assert_old_set_survived(member, before)


def test_regeneration_after_the_sign_in_was_revoked_issues_nothing(member, monkeypatch):
    """An admin reset lands between the first permission check and the lock."""
    client = granted_client(member.user)
    real = views_2fa._require_reauth

    def then_reset(request, purpose):
        monkeypatch.setattr(views_2fa, "_require_reauth", real)
        real(request, purpose)
        twofactor.invalidate_backup_codes(member.user)
        AuthChallenge.all_companies.filter(user=member.user).update(revoked_at=timezone.now())

    monkeypatch.setattr(views_2fa, "_require_reauth", then_reset)
    assert_error(post(client, REGENERATE), 401, "unauthenticated")
    assert generation_of(member.user) is None
    assert BackupCodeGeneration.all_companies.filter(user=member.user).count() == 1


# --- codes issued before this rule ------------------------------------------------------------


def test_legacy_unused_codes_keep_working_from_their_original_issue_date(member):
    issued = timezone.now() - dt.timedelta(days=700)
    backdate(member.user, issued)
    first = BackupCode.all_companies.filter(user=member.user, position=1)
    first.update(used_at=timezone.now() - dt.timedelta(days=600))  # consumed when one-use

    assert not use(member.user, member.codes[0])  # consumed stays consumed
    assert use(member.user, member.codes[1]) and use(member.user, member.codes[1])
    left, expires_at, expired = twofactor.backup_code_status(member.user)
    assert (left, expired) == (7, False)
    assert expires_at == twofactor.backup_codes_expire_at(issued)
    assert generation_of(member.user).issued_at == issued
    assert first.get().used_at is not None


def test_legacy_codes_older_than_five_years_are_refused(member):
    backdate(member.user, timezone.now() - dt.timedelta(days=5 * 366 + 1))
    assert not use(member.user, member.codes[1])


def test_a_revoked_set_stays_revoked(member):
    twofactor.invalidate_backup_codes(member.user)
    assert not any(use(member.user, code) for code in member.codes)
    assert twofactor.backup_code_status(member.user) == (0, None, False)


@pytest.mark.parametrize("revoke_newest", [False, True])
def test_only_the_newest_set_counts_even_if_an_older_one_was_left_active(member, revoke_newest):
    """The earlier code could leave two sets active after concurrent regenerations."""
    old = generation_of(member.user)
    new = twofactor.issue_backup_codes(member.user)
    BackupCodeGeneration.all_companies.filter(pk=old.pk).update(invalidated_at=None)
    if revoke_newest:
        BackupCodeGeneration.all_companies.filter(user=member.user).exclude(pk=old.pk).update(
            invalidated_at=timezone.now()
        )
    assert not use(member.user, member.codes[0])
    assert use(member.user, new[0]) is not revoke_newest
    assert twofactor.backup_code_status(member.user)[0] == (0 if revoke_newest else 8)


# --- admins -----------------------------------------------------------------------------------


def test_admin_session_shows_their_own_sets_expiry(company_a):
    admin = make_user(company_a, "codes.admin", role="admin")
    client = signed_in(admin)
    assert "backupCodesExpireAt" not in client.get("/api/v1/auth/me").json()
    twofactor.issue_backup_codes(admin)
    body = client.get("/api/v1/auth/me").json()
    assert body["backupCodesExpired"] is False
    assert body["backupCodesExpireAt"].endswith("+06:00")
