"""Change authenticator with a backup code (admins and employees)."""

import time
from types import SimpleNamespace

import pyotp
import pytest
from django.utils import timezone

from accounts import twofactor
from accounts.crypto import decrypt
from accounts.models import AuthChallenge, BackupCode, TotpCredential
from core.models import AuditEvent
from tests.conftest import make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

MOVE = "/api/v1/me/security/authenticator/move"


def use(user, code: str) -> bool:
    return twofactor.use_backup_code(SimpleNamespace(user=user), code, context="test")


def totp(secret: str) -> str:
    return pyotp.TOTP(secret).at(time.time())


def _admin(company):
    return make_user(company, "move.admin", role="admin")


def _employee(company):
    return make_employee(company, "IA-1101", "move.employee").user


@pytest.mark.parametrize("make", [_admin, _employee], ids=["admin", "employee"])
def test_backup_code_move_full_flow(company_a, make):
    user = make(company_a)
    old_secret = pyotp.random_base32()
    twofactor.set_confirmed_secret(user, old_secret)
    old_codes = twofactor.issue_backup_codes(user)
    other = signed_in(user)  # a second browser session
    client = signed_in(user)

    started = post(client, MOVE, {"code": old_codes[0].lower()})
    assert started.status_code == 200, started.content
    assert set(started.json()) == {"data"}
    challenge = AuthChallenge.all_companies.filter(user=user).order_by("-pk").first()
    assert challenge.step == "two_factor_setup"
    assert AuditEvent.all_companies.filter(
        actor_user=user, action="credentials.authenticator_move_started"
    ).exists()

    # The code is not consumed; the old authenticator works until the new one is confirmed.
    assert not BackupCode.all_companies.filter(user=user, used_at__isnull=False).exists()
    new_secret = client.get("/api/v1/auth/two-factor/setup").json()["setupKey"].replace(" ", "")
    assert new_secret != old_secret
    assert twofactor.verify_totp(user, totp(old_secret))
    assert other.get("/api/v1/auth/me").status_code == 200

    confirmed = post(client, "/api/v1/auth/two-factor/confirm", {"code": totp(new_secret)})
    assert confirmed.status_code == 200, confirmed.content
    assert decrypt(TotpCredential.all_companies.get(user=user).secret_encrypted) == new_secret

    codes = client.get("/api/v1/auth/backup-codes").json()
    assert len(codes) == 8
    assert not use(user, old_codes[1])  # old set no longer works
    assert use(user, codes[0])

    assert other.get("/api/v1/auth/me").status_code == 401  # other sessions signed out
    finished = post(client, "/api/v1/auth/onboarding/finish")
    assert finished.status_code == 200, finished.content
    assert client.get("/api/v1/auth/me").status_code == 200
    assert AuditEvent.all_companies.filter(
        actor_user=user, action="credentials.authenticator_moved"
    ).exists()


def test_consumed_or_wrong_backup_code_is_refused(company_a):
    user = _employee(company_a)
    twofactor.set_confirmed_secret(user, pyotp.random_base32())
    codes = twofactor.issue_backup_codes(user)
    # Consumed while codes were one-use.
    BackupCode.all_companies.filter(user=user, position=1).update(used_at=timezone.now())
    client = signed_in(user)

    assert_error(post(client, MOVE, {"code": codes[0]}), 422, "invalid_code")
    assert_error(post(client, MOVE, {"code": "ZZZZ-ZZZZ"}), 422, "invalid_code")
    assert_error(post(client, MOVE, {"code": "123456"}), 422, "validation")
    challenge = AuthChallenge.all_companies.get(user=user)
    assert challenge.step == "done"
    assert TotpCredential.all_companies.get(user=user).pending_secret_encrypted == ""
