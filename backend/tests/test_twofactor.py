"""B2b: authenticator setup/verify, backup codes, reauthentication, recovery, admin actions."""

import datetime as dt
import io
import re
import time

import pyotp
import pytest
from django.core.management import call_command
from django.utils import timezone

from accounts.models import (
    AuthChallenge,
    BackupCode,
    BackupCodeGeneration,
    PasswordResetRequest,
    TotpCredential,
    TwoFactorReset,
    User,
)
from core.models import AuditEvent, Company
from tests.conftest import csrf_client, make_employee, post
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

SADIA = ("sadia.karim", "Glass@Sky7", "LAOQIEEV7CBLUYFANHGY3ZIM3UR6R63Y")
RAHIM = ("rahim.uddin", "Ember@Field9", "NV5FSWL4JH7PV5VFBJW3CSQFTRXXAYUT")
AYESHA = ("ayesha.siddika", "Willow@Tide3")
CODE_RE = re.compile(r"^[A-Z0-9]{4}-[A-Z0-9]{4}$")


@pytest.fixture(autouse=True)
def demo(settings):
    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    settings.DEBUG = False


def totp(secret: str, steps_ahead: int = 0) -> str:
    """A valid code; `steps_ahead=1` gives the next 30-second code (still inside the window)."""
    return pyotp.TOTP(secret).at(time.time() + 30 * steps_ahead)


def login(client, username, password):
    return post(client, "/api/v1/auth/login", {"username": username, "password": password})


def sign_in(username, password, secret):
    client = csrf_client()
    assert login(client, username, password).json()["authStep"] == "verify"
    response = post(client, "/api/v1/auth/verify", {"code": totp(secret), "trustDevice": False})
    assert response.status_code == 200, response.content
    return client


def reauth(client, password, code, purpose):
    return post(
        client,
        "/api/v1/auth/reauthenticate",
        {"currentPassword": password, "code": code, "purpose": purpose},
    )


# --- end-to-end sign-in --------------------------------------------------------------------


def test_sadia_full_sign_in_reaches_done():
    client = csrf_client()
    assert login(client, *SADIA[:2]).json()["authStep"] == "verify"
    response = post(client, "/api/v1/auth/verify", {"code": totp(SADIA[2]), "trustDevice": True})
    body = response.json()
    assert body["authStep"] == "done" and body["role"] == "admin"
    assert client.get("/api/v1/auth/me").json()["authStep"] == "done"


def test_rahim_full_sign_in_with_totp_and_later_with_backup_code():
    client = sign_in(*RAHIM)
    assert client.get("/api/v1/auth/me").json()["authStep"] == "done"

    assert reauth(client, RAHIM[1], totp(RAHIM[2], 1), "backup_codes").status_code == 204
    result = post(client, "/api/v1/me/security/backup-codes/regenerate").json()
    assert set(result) == {"data", "backupCodes"}  # MyCommandResult
    assert result["data"]["security"]["backupCodesLeft"] == 8
    codes = result["backupCodes"]
    post(client, "/api/v1/auth/logout")

    again = csrf_client()
    login(again, *RAHIM[:2])
    done = post(again, "/api/v1/auth/verify", {"code": codes[0].lower()})
    assert done.json()["authStep"] == "done"

    third = csrf_client()
    login(third, *RAHIM[:2])
    reused = post(third, "/api/v1/auth/verify", {"code": codes[0]})
    assert reused.json()["authStep"] == "done"  # a code is not consumed by use


def test_ayesha_first_login_full_onboarding():
    client = csrf_client()
    assert login(client, *AYESHA).json()["authStep"] == "new_password"
    changed = post(client, "/api/v1/auth/password", {"newPassword": "Fresh@Start5"})
    assert changed.json()["authStep"] == "two_factor_setup"

    setup = client.get("/api/v1/auth/two-factor/setup")
    assert setup["Cache-Control"] == "no-store"
    setup_body = setup.json()
    assert set(setup_body) == {"setupKey", "otpauthUri"}
    secret = setup_body["setupKey"].replace(" ", "")
    assert re.fullmatch(r"([A-Z2-7]{4} ){7}[A-Z2-7]{4}", setup_body["setupKey"])
    assert "ayesha.siddika" in setup_body["otpauthUri"] and secret in setup_body["otpauthUri"]
    assert client.get("/api/v1/auth/two-factor/setup").json() == setup_body  # stable pending

    qr = client.get("/api/v1/auth/two-factor/qr")
    assert qr.status_code == 200 and qr["Content-Type"] == "image/svg+xml"
    assert qr.content.lstrip().startswith(b"<?xml") or b"<svg" in qr.content[:200]

    wrong = post(client, "/api/v1/auth/two-factor/confirm", {"code": "000000"})
    assert assert_error(wrong, 422, "invalid_code")["details"] == {"attemptsLeft": 4}
    confirmed = post(client, "/api/v1/auth/two-factor/confirm", {"code": totp(secret)})
    assert confirmed.json()["authStep"] == "backup_codes"

    assert_error(post(client, "/api/v1/auth/onboarding/finish"), 409, "conflict")
    codes = client.get("/api/v1/auth/backup-codes").json()
    assert len(codes) == 8 and len(set(codes)) == 8 and all(CODE_RE.match(c) for c in codes)
    assert_error(client.get("/api/v1/auth/backup-codes"), 409, "conflict")  # shown once

    finished = post(client, "/api/v1/auth/onboarding/finish").json()
    assert finished["authStep"] == "done" and finished["firstLogin"] is False
    ayesha = User.objects.get(username="ayesha.siddika")
    assert ayesha.credential_ready and ayesha.onboarding_completed_at is not None

    # Secrets at rest: TOTP encrypted, codes hashed, nothing raw in the database.
    cred = TotpCredential.all_companies.get(user=ayesha)
    assert secret not in cred.secret_encrypted and cred.confirmed_at
    hashes = list(BackupCode.all_companies.filter(user=ayesha).values_list("code_hash", flat=True))
    assert len(hashes) == 8 and all(h.startswith("argon2") for h in hashes)
    assert not any(code in h for code in codes for h in hashes)

    # Next sign-in uses the new authenticator.
    later = csrf_client()
    assert login(later, "ayesha.siddika", "Fresh@Start5").json()["authStep"] == "verify"


# --- setup and verify rules -------------------------------------------------------------------


def _ayesha_at_setup():
    client = csrf_client()
    login(client, *AYESHA)
    post(client, "/api/v1/auth/password", {"newPassword": "Fresh@Start5"})
    secret = client.get("/api/v1/auth/two-factor/setup").json()["setupKey"].replace(" ", "")
    return client, secret


def test_setup_accepts_totp_only():
    client, _ = _ayesha_at_setup()
    body = assert_error(
        post(client, "/api/v1/auth/two-factor/confirm", {"code": "ABCD-EFGH"}), 422, "validation"
    )
    assert "code" in body["errors"]


def test_setup_endpoints_need_the_setup_step():
    client = sign_in(*RAHIM)
    assert_error(client.get("/api/v1/auth/two-factor/setup"), 401, "unauthenticated")
    assert_error(client.get("/api/v1/auth/two-factor/qr"), 401, "unauthenticated")
    assert_error(csrf_client().get("/api/v1/auth/backup-codes"), 401, "unauthenticated")


def test_lost_display_reissue_replaces_all_codes():
    client, secret = _ayesha_at_setup()
    post(client, "/api/v1/auth/two-factor/confirm", {"code": totp(secret)})
    first = client.get("/api/v1/auth/backup-codes").json()
    reissue = post(client, "/api/v1/auth/backup-codes/reissue", {"code": totp(secret, 1)})
    assert reissue.status_code == 204
    second = client.get("/api/v1/auth/backup-codes").json()
    assert len(second) == 8 and set(first).isdisjoint(second)
    ayesha = User.objects.get(username="ayesha.siddika")
    active = BackupCodeGeneration.all_companies.filter(user=ayesha, invalidated_at__isnull=True)
    assert active.count() == 1


def test_totp_code_cannot_be_replayed():
    code = totp(RAHIM[2])
    first = csrf_client()
    login(first, *RAHIM[:2])
    assert post(first, "/api/v1/auth/verify", {"code": code}).status_code == 200
    second = csrf_client()
    login(second, *RAHIM[:2])
    assert_error(post(second, "/api/v1/auth/verify", {"code": code}), 422, "invalid_code")


def test_verify_locks_after_five_failures_across_code_types():
    client = csrf_client()
    login(client, *RAHIM[:2])
    for i, code in enumerate(["000000", "ABCD-EFGH", "111111", "WXYZ-2345"]):
        body = assert_error(
            post(client, "/api/v1/auth/verify", {"code": code}), 422, "invalid_code"
        )
        assert body["details"] == {"attemptsLeft": 4 - i}
    locked = post(client, "/api/v1/auth/verify", {"code": "222222"})
    assert assert_error(locked, 423, "locked")["details"] == {"lockedMinutes": 15}
    # A new challenge does not reset the counter, and a correct code does not bypass it.
    other = csrf_client()
    login(other, *RAHIM[:2])
    assert_error(post(other, "/api/v1/auth/verify", {"code": totp(RAHIM[2])}), 423, "locked")


def test_verify_only_in_verify_step():
    client = sign_in(*RAHIM)
    assert_error(
        post(client, "/api/v1/auth/verify", {"code": totp(RAHIM[2], 1)}), 401, "unauthenticated"
    )


# --- reauthentication and regenerate ------------------------------------------------------------


def test_regenerate_needs_a_fresh_one_use_grant():
    client = sign_in(*RAHIM)
    url = "/api/v1/me/security/backup-codes/regenerate"
    assert_error(post(client, url), 403, "forbidden")

    assert reauth(client, RAHIM[1], totp(RAHIM[2], 1), "credential_admin").status_code == 204
    assert_error(post(client, url), 403, "forbidden")  # wrong purpose

    AuthChallenge.all_companies.filter(user__username="rahim.uddin").update(
        reauth_purpose="backup_codes", reauth_expires_at=timezone.now() - dt.timedelta(seconds=1)
    )
    assert_error(post(client, url), 403, "forbidden")  # expired


def test_regenerate_issues_eight_new_codes_once():
    client = sign_in(*RAHIM)
    reauth(client, RAHIM[1], totp(RAHIM[2], 1), "backup_codes")
    response = post(client, "/api/v1/me/security/backup-codes/regenerate")
    assert response["Cache-Control"] == "no-store"
    codes = response.json()["backupCodes"]
    assert len(codes) == 8 and all(CODE_RE.match(c) for c in codes)
    assert_error(post(client, "/api/v1/me/security/backup-codes/regenerate"), 403, "forbidden")


def test_regenerate_is_employee_only():
    client = sign_in(*SADIA)
    reauth(client, SADIA[1], totp(SADIA[2], 1), "backup_codes")
    assert_error(post(client, "/api/v1/me/security/backup-codes/regenerate"), 403, "forbidden")


def test_reauth_wrong_password_and_wrong_code():
    client = sign_in(*RAHIM)
    bad_password = reauth(client, "Wrong@Pass1", totp(RAHIM[2], 1), "backup_codes")
    assert assert_error(bad_password, 422, "invalid_credentials")["details"] == {"attemptsLeft": 4}
    bad_code = reauth(client, RAHIM[1], "000000", "backup_codes")
    assert assert_error(bad_code, 422, "invalid_code")["details"] == {"attemptsLeft": 3}


def test_reauth_needs_finished_sign_in():
    client = csrf_client()
    login(client, *RAHIM[:2])
    assert_error(reauth(client, RAHIM[1], totp(RAHIM[2]), "backup_codes"), 401, "unauthenticated")


# --- forgot password ------------------------------------------------------------------------------


def test_reset_request_is_identical_for_known_and_unknown_users():
    known = post(csrf_client(), "/api/v1/auth/password-reset-requests", {"username": "Rahim.Uddin"})
    unknown = post(csrf_client(), "/api/v1/auth/password-reset-requests", {"username": "nobody.x"})
    assert known.status_code == unknown.status_code == 204
    assert known.content == unknown.content == b""
    request = PasswordResetRequest.all_companies.get()
    assert request.user.username == "rahim.uddin" and request.status == "pending"


def test_reset_request_validation_and_ip_limit():
    client = csrf_client()
    assert_error(
        post(client, "/api/v1/auth/password-reset-requests", {"username": ""}), 422, "validation"
    )
    for i in range(10):
        post(client, "/api/v1/auth/password-reset-requests", {"username": f"user.{i}"})
    limited = post(client, "/api/v1/auth/password-reset-requests", {"username": "rahim.uddin"})
    assert_error(limited, 429, "rate_limited")


# --- admin credential actions ------------------------------------------------------------------


def test_admin_temporary_password_needs_reauth_and_forces_change():
    rahim = sign_in(*RAHIM)
    post(csrf_client(), "/api/v1/auth/password-reset-requests", {"username": "rahim.uddin"})
    sadia = sign_in(*SADIA)
    url = "/api/v1/admin/employees/IA-1024/temporary-password"
    body = {"temporaryPassword": "Temp@Hand0ff", "reason": "In-person handoff"}
    assert_error(post(sadia, url, body), 403, "forbidden")

    assert reauth(sadia, SADIA[1], totp(SADIA[2], 1), "credential_admin").status_code == 204
    assert post(sadia, url, body).status_code == 204

    assert_error(rahim.get("/api/v1/auth/me"), 401, "unauthenticated")  # old sign-in revoked
    again = csrf_client()
    response = login(again, "rahim.uddin", "Temp@Hand0ff").json()
    assert response["authStep"] == "new_password" and response["firstLogin"] is True
    changed = post(again, "/api/v1/auth/password", {"newPassword": "Mine@Again7"})
    assert changed.json()["authStep"] == "verify"  # authenticator kept

    audit = AuditEvent.all_companies.get(action="credentials.temporary_password_set")
    assert audit.actor_user.username == "sadia.karim" and audit.subject_public_id == "IA-1024"
    assert "Temp@Hand0ff" not in str(audit.metadata)
    assert PasswordResetRequest.all_companies.get().status == "handled"


def test_admin_temporary_password_validation_and_scope():
    sadia = sign_in(*SADIA)
    reauth(sadia, SADIA[1], totp(SADIA[2], 1), "credential_admin")
    weak = post(
        sadia,
        "/api/v1/admin/employees/IA-1024/temporary-password",
        {"temporaryPassword": "weak", "reason": "x"},
    )
    assert "temporaryPassword" in assert_error(weak, 422, "validation")["errors"]
    # A rejected request does not use up the grant.

    other = Company.objects.create(name="Other", slug="other")
    make_employee(other, "IA-5001", "outsider.one")
    foreign = post(
        sadia,
        "/api/v1/admin/employees/IA-5001/temporary-password",
        {"temporaryPassword": "Temp@Hand0ff", "reason": "x"},
    )
    assert_error(foreign, 404, "not_found")


def test_employee_cannot_use_admin_credential_endpoints():
    rahim = sign_in(*RAHIM)
    reset = post(rahim, "/api/v1/admin/employees/IA-1028/two-factor/reset", {"reason": "x"})
    assert_error(reset, 403, "forbidden")
    temp = post(
        rahim,
        "/api/v1/admin/employees/IA-1028/temporary-password",
        {"temporaryPassword": "Temp@Hand0ff", "reason": "x"},
    )
    assert_error(temp, 403, "forbidden")


def test_admin_two_factor_reset_removes_authenticator_and_signs_out():
    rahim = sign_in(*RAHIM)
    sadia = sign_in(*SADIA)
    url = "/api/v1/admin/employees/IA-1024/two-factor/reset"
    assert_error(post(sadia, url, {"reason": "Phone replaced in person"}), 403, "forbidden")
    AuthChallenge.all_companies.filter(user__username="sadia.karim").update(
        reauth_purpose="backup_codes", reauth_expires_at=timezone.now() + dt.timedelta(minutes=5)
    )
    assert_error(post(sadia, url, {"reason": "x"}), 403, "forbidden")  # wrong purpose

    assert reauth(sadia, SADIA[1], totp(SADIA[2], 1), "credential_admin").status_code == 204
    assert "reason" in assert_error(post(sadia, url, {"reason": ""}), 422, "validation")["errors"]
    reset = post(sadia, url, {"reason": "Phone replaced in person"})
    assert reset.status_code == 200
    assert_error(post(sadia, url, {"reason": "Again"}), 403, "forbidden")  # grant is one-use
    assert reset.json()["resets"][-1]["employeeId"] == "IA-1024"  # AdminData

    user = User.objects.get(username="rahim.uddin")
    assert not TotpCredential.all_companies.filter(user=user).exists()
    assert not BackupCodeGeneration.all_companies.filter(
        user=user, invalidated_at__isnull=True
    ).exists()
    assert_error(rahim.get("/api/v1/auth/me"), 401, "unauthenticated")
    reset = TwoFactorReset.all_companies.get()
    assert reset.reset_by.username == "sadia.karim" and reset.reason == "Phone replaced in person"
    assert AuditEvent.all_companies.filter(action="credentials.two_factor_reset").count() == 1

    again = csrf_client()
    assert login(again, *RAHIM[:2]).json()["authStep"] == "two_factor_setup"


def test_admin_two_factor_reset_foreign_user_is_404():
    other = Company.objects.create(name="Other", slug="other")
    make_employee(other, "IA-5001", "outsider.one")
    sadia = sign_in(*SADIA)
    reauth(sadia, SADIA[1], totp(SADIA[2], 1), "credential_admin")
    response = post(sadia, "/api/v1/admin/employees/IA-5001/two-factor/reset", {"reason": "x"})
    assert_error(response, 404, "not_found")


def test_admin_created_employee_signs_in_with_slip_password_and_onboards():
    """Add Employee with a temporary password: the slip password works exactly once, then the
    employee must choose their own password and set up the authenticator."""
    sadia = sign_in(*SADIA)
    body = {
        "id": "IA-2101",
        "fullName": "Slip Tester",
        "username": "slip.tester",
        "departmentId": "graphic-design",
        "roleId": "graphic-designer",
        "joiningDate": "2026-01-05",
        "baseSalary": 30000,
        "fingerprintId": "",
        "reportsTo": "",
        "officeStart": "10:00",
        "officeEnd": "19:00",
        "workingHours": 8,
        "graceMinutes": 10,
        "weeklyOff": ["fri"],
        "status": "active",
        "tempPassword": "Slip@Hand0ff",
    }
    created = post(sadia, "/api/v1/admin/employees", body)
    assert created.status_code == 201, created.content
    assert "Slip@Hand0ff" not in created.content.decode()
    user = User.objects.get(username="slip.tester")
    assert user.credential_ready and user.must_change_password
    assert user.password.startswith("argon2") and "Slip@Hand0ff" not in user.password
    audit = AuditEvent.all_companies.get(action="employee.created", subject_public_id="IA-2101")
    assert "Slip@Hand0ff" not in str(audit.metadata)

    client = csrf_client()
    assert login(client, "slip.tester", "Slip@Hand0ff").json()["authStep"] == "new_password"
    assert client.get("/api/v1/me").status_code == 401  # no business access yet
    changed = post(client, "/api/v1/auth/password", {"newPassword": "Own@Choice42"})
    assert changed.json()["authStep"] == "two_factor_setup"
    secret = client.get("/api/v1/auth/two-factor/setup").json()["setupKey"].replace(" ", "")
    confirmed = post(client, "/api/v1/auth/two-factor/confirm", {"code": totp(secret)})
    assert confirmed.json()["authStep"] == "backup_codes"
    assert len(client.get("/api/v1/auth/backup-codes").json()) == 8
    assert post(client, "/api/v1/auth/onboarding/finish").json()["authStep"] == "done"
    assert client.get("/api/v1/me").status_code == 200

    # The slip password is gone; the employee's own password now leads to the code step.
    assert_error(login(csrf_client(), "slip.tester", "Slip@Hand0ff"), 422, "invalid_credentials")
    assert login(csrf_client(), "slip.tester", "Own@Choice42").json()["authStep"] == "verify"


def test_two_factor_attempts_share_the_10_per_minute_ip_cap():
    """Even when each account stays below its own 5-failure lock, one IP cannot keep guessing."""
    first = sign_in(*RAHIM)
    second = sign_in(*SADIA)

    for _ in range(4):
        assert_error(reauth(first, RAHIM[1], "000000", "backup_codes"), 422, "invalid_code")
    for _ in range(2):
        assert_error(reauth(second, SADIA[1], "000000", "backup_codes"), 422, "invalid_code")

    # 10 attempts are now recorded for this IP (four login/verify rows plus the six above).
    limited = reauth(second, SADIA[1], "000000", "backup_codes")
    assert_error(limited, 429, "rate_limited")
    assert limited["Retry-After"] == "60"
