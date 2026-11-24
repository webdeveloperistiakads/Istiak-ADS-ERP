"""B2a: login, logout, me, first-login password change, rate limits (seed_demo users)."""

import datetime as dt
import io

import pytest
from django.core.management import call_command
from django.utils import timezone

from accounts.models import AuthChallenge, AuthLockout, LoginAttempt, User
from tests.conftest import csrf_client, post
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

SADIA = ("sadia.karim", "Glass@Sky7")
RAHIM = ("rahim.uddin", "Ember@Field9")
AYESHA = ("ayesha.siddika", "Willow@Tide3")


@pytest.fixture(autouse=True)
def demo(settings):
    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    settings.DEBUG = False


def login(client, username, password, **extra):
    return post(client, "/api/v1/auth/login", {"username": username, "password": password, **extra})


# --- login ------------------------------------------------------------------------


def test_admin_login_returns_session_user_at_verify_step():
    client = csrf_client()
    response = login(client, *SADIA, remember=True)
    assert response.status_code == 200
    assert response.json() == {
        "username": "sadia.karim",
        "role": "admin",
        "fullName": "Sadia Karim",
        "subtitle": "Admin",
        "avatarTone": "sky",
        "firstLogin": False,
        "authStep": "verify",
        "twoFactorEnabled": True,
    }
    assert "sessionid" in response.cookies


def test_employee_login_is_never_done_without_second_factor():
    client = csrf_client()
    body = login(client, *RAHIM).json()
    assert body["role"] == "employee" and body["authStep"] == "verify"
    assert client.get("/api/v1/auth/me").json()["authStep"] == "verify"


def test_username_is_trimmed_and_case_insensitive():
    response = login(csrf_client(), "  Rahim.Uddin ", RAHIM[1])
    assert response.status_code == 200


def test_wrong_password_and_unknown_user_look_identical():
    wrong = login(csrf_client(), "rahim.uddin", "Nope@Pass1")
    unknown = login(csrf_client(), "no.such.user", "Nope@Pass1")
    a = assert_error(wrong, 422, "invalid_credentials")
    b = assert_error(unknown, 422, "invalid_credentials")
    for body in (a, b):
        body.pop("requestId")
    assert (
        a
        == b
        == {
            "message": "The username or password is incorrect.",
            "code": "invalid_credentials",
            "details": {"attemptsLeft": 4},
            "errors": {},
        }
    )


def test_disabled_account_gets_the_same_invalid_credentials():
    User.objects.filter(username="rahim.uddin").update(is_active=False)
    assert_error(login(csrf_client(), *RAHIM), 422, "invalid_credentials")


def test_login_validation_errors_are_422():
    body = assert_error(login(csrf_client(), "", ""), 422, "validation")
    assert {"username", "password"} <= set(body["errors"])


def test_login_without_csrf_token_is_419():
    client = csrf_client()
    response = client.post(
        "/api/v1/auth/login",
        {"username": SADIA[0], "password": SADIA[1]},
        content_type="application/json",
    )
    assert_error(response, 419, "csrf_token_mismatch")


def test_login_with_localhost_3001_origin_is_accepted_by_csrf():
    client = csrf_client()
    client.get("/api/v1/auth/csrf")
    response = client.post(
        "/api/v1/auth/login",
        {"username": SADIA[0], "password": SADIA[1]},
        content_type="application/json",
        HTTP_ORIGIN="http://localhost:3001",
        HTTP_REFERER="http://localhost:3001/login/",
        HTTP_X_XSRF_TOKEN=client.cookies["XSRF-TOKEN"].value,
    )
    assert response.status_code == 200


def test_login_rotates_session_key():
    client = csrf_client()
    client.get("/api/v1/auth/csrf")
    before = client.cookies.get("sessionid")
    login(client, *RAHIM)
    assert client.cookies["sessionid"].value != (before.value if before else None)


# --- me / logout --------------------------------------------------------------------


def test_me_signed_out_is_401():
    assert_error(csrf_client().get("/api/v1/auth/me"), 401, "unauthenticated")


def test_logout_ends_session_and_revokes_challenge():
    client = csrf_client()
    login(client, *SADIA)
    assert post(client, "/api/v1/auth/logout").status_code == 204
    assert_error(client.get("/api/v1/auth/me"), 401, "unauthenticated")
    assert AuthChallenge.all_companies.get().revoked_at is not None


def test_logout_signed_out_is_401():
    assert_error(post(csrf_client(), "/api/v1/auth/logout"), 401, "unauthenticated")


def test_expired_challenge_is_401():
    client = csrf_client()
    login(client, *RAHIM)
    AuthChallenge.all_companies.update(expires_at=timezone.now() - dt.timedelta(seconds=1))
    assert_error(client.get("/api/v1/auth/me"), 401, "unauthenticated")


def test_disabled_account_mid_session_is_403():
    client = csrf_client()
    login(client, *RAHIM)
    User.objects.filter(username="rahim.uddin").update(is_active=False)
    assert_error(client.get("/api/v1/auth/me"), 403, "forbidden")


# --- first login: temporary password must be changed first ---------------------------


def test_first_login_requires_new_password_step():
    client = csrf_client()
    body = login(client, *AYESHA).json()
    assert body["firstLogin"] is True and body["authStep"] == "new_password"


def test_first_login_change_password_moves_to_two_factor_setup():
    client = csrf_client()
    login(client, *AYESHA)
    response = post(client, "/api/v1/auth/password", {"newPassword": "Fresh@Start5"})
    assert response.status_code == 200
    body = response.json()
    assert body["authStep"] == "two_factor_setup" and body["firstLogin"] is False
    assert client.get("/api/v1/auth/me").json()["authStep"] == "two_factor_setup"
    ayesha = User.objects.get(username="ayesha.siddika")
    assert ayesha.check_password("Fresh@Start5") and not ayesha.must_change_password


def test_change_password_rules_and_must_differ():
    client = csrf_client()
    login(client, *AYESHA)
    weak = assert_error(
        post(client, "/api/v1/auth/password", {"newPassword": "short"}), 422, "validation"
    )
    assert "newPassword" in weak["errors"]
    same = post(client, "/api/v1/auth/password", {"newPassword": AYESHA[1]})
    assert "newPassword" in assert_error(same, 422, "validation")["errors"]


def test_change_password_only_in_new_password_step():
    client = csrf_client()
    login(client, *RAHIM)  # at verify, not new_password
    assert_error(
        post(client, "/api/v1/auth/password", {"newPassword": "Fresh@Start5"}),
        401,
        "unauthenticated",
    )
    signed_out = csrf_client()
    assert_error(
        post(signed_out, "/api/v1/auth/password", {"newPassword": "Fresh@Start5"}),
        401,
        "unauthenticated",
    )


# --- lockout and rate limit ------------------------------------------------------------


def test_fifth_failure_locks_for_15_minutes_even_with_correct_password():
    client = csrf_client()
    for left in (4, 3, 2, 1):
        body = assert_error(login(client, "rahim.uddin", "Nope@Pass1"), 422, "invalid_credentials")
        assert body["details"] == {"attemptsLeft": left}
    locked = login(client, "rahim.uddin", "Nope@Pass1")
    assert assert_error(locked, 423, "locked")["details"] == {"lockedMinutes": 15}
    assert locked["Retry-After"] == "900"
    assert_error(login(client, *RAHIM), 423, "locked")  # correct password does not bypass


def test_lock_expires_and_success_resets_counter():
    client = csrf_client()
    for _ in range(5):
        login(client, "rahim.uddin", "Nope@Pass1")
    AuthLockout.objects.update(locked_until=timezone.now() - dt.timedelta(seconds=1))
    assert login(client, *RAHIM).status_code == 200
    assert AuthLockout.objects.get(stage="password").failed_count == 0


def test_lock_is_per_username():
    client = csrf_client()
    for _ in range(5):
        login(client, "rahim.uddin", "Nope@Pass1")
    assert login(client, *SADIA).status_code == 200


def test_unknown_usernames_also_lock():
    client = csrf_client()
    for _ in range(5):
        response = login(client, "ghost.user", "Nope@Pass1")
    assert_error(response, 423, "locked")


def test_ip_limit_is_10_per_minute():
    client = csrf_client()
    for i in range(10):
        login(client, f"user.{i}", "Nope@Pass1")
    response = login(client, *SADIA)
    assert_error(response, 429, "rate_limited")
    assert response["Retry-After"] == "60"


def test_attempts_store_no_raw_username():
    login(csrf_client(), "rahim.uddin", "Nope@Pass1")
    attempt = LoginAttempt.objects.get()
    assert "rahim" not in attempt.identifier_hmac and not attempt.succeeded
