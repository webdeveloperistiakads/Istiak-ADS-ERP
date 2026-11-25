"""TWO_FACTOR_ENABLED=false: password-only sign-in and step-up; saved authenticators are kept."""

import io

import pytest
from django.core.management import call_command

from accounts.models import AuthChallenge, TotpCredential, User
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
    settings.TWO_FACTOR_ENABLED = False


def login(client, username, password):
    return post(client, "/api/v1/auth/login", {"username": username, "password": password})


def test_admin_password_login_is_done_and_reaches_business_data():
    client = csrf_client()
    body = login(client, *SADIA).json()
    assert body["authStep"] == "done" and body["twoFactorEnabled"] is False
    assert client.get("/api/v1/auth/me").json()["authStep"] == "done"
    assert client.get("/api/v1/admin/dashboard").status_code == 200
    challenge = AuthChallenge.all_companies.get(user__username="sadia.karim")
    assert challenge.completed_at is not None


def test_employee_password_login_is_done():
    client = csrf_client()
    assert login(client, *RAHIM).json()["authStep"] == "done"
    assert client.get("/api/v1/me").status_code == 200


def test_wrong_password_still_fails():
    assert_error(login(csrf_client(), "rahim.uddin", "Nope@Pass1"), 422, "invalid_credentials")


def test_first_login_changes_password_then_is_done():
    client = csrf_client()
    assert login(client, *AYESHA).json()["authStep"] == "new_password"
    response = post(client, "/api/v1/auth/password", {"newPassword": "Fresh@Start5"})
    assert response.status_code == 200, response.content
    assert response.json()["authStep"] == "done"
    user = User.objects.get(username="ayesha.siddika")
    assert user.onboarding_completed_at is not None and not user.must_change_password


def test_reauth_needs_only_the_password():
    client = csrf_client()
    login(client, *SADIA)
    wrong = post(
        client,
        "/api/v1/auth/reauthenticate",
        {"currentPassword": "Nope@Pass1", "purpose": "credential_admin"},
    )
    assert_error(wrong, 422, "invalid_credentials")
    ok = post(
        client,
        "/api/v1/auth/reauthenticate",
        {"currentPassword": SADIA[1], "purpose": "credential_admin"},
    )
    assert ok.status_code == 204, ok.content


def test_reauth_without_code_is_rejected_while_two_factor_is_on(settings):
    settings.TWO_FACTOR_ENABLED = True
    client = csrf_client()
    login(client, *SADIA)  # step "verify": reauth itself needs a full sign-in first
    challenge = AuthChallenge.all_companies.get(user__username="sadia.karim")
    challenge.step = "done"
    challenge.save()
    response = post(
        client,
        "/api/v1/auth/reauthenticate",
        {"currentPassword": SADIA[1], "purpose": "credential_admin"},
    )
    body = assert_error(response, 422, "validation")
    assert "code" in body["errors"]


def test_authenticator_actions_are_closed_while_off():
    client = csrf_client()
    login(client, *RAHIM)
    assert_error(post(client, "/api/v1/me/security/authenticator/move", {}), 409, "conflict")
    assert_error(post(client, "/api/v1/me/security/backup-codes/regenerate", {}), 409, "conflict")


def test_turning_it_back_on_restores_the_saved_authenticator(settings):
    assert TotpCredential.all_companies.filter(user__username="sadia.karim").exists()
    login(csrf_client(), *SADIA)  # signing in while off changes nothing
    settings.TWO_FACTOR_ENABLED = True
    body = login(csrf_client(), *SADIA).json()
    assert body["authStep"] == "verify" and body["twoFactorEnabled"] is True


def test_prod_two_factor_defaults_true_and_warns_if_disabled_when_debug_false(
    settings, caplog, monkeypatch
):
    import importlib
    import logging

    from accounts.apps import warn_if_two_factor_disabled

    # 1. Production settings default TWO_FACTOR_ENABLED to True when env var is absent
    monkeypatch.delenv("TWO_FACTOR_ENABLED", raising=False)
    monkeypatch.setenv("DJANGO_ALLOWED_HOSTS", "example.com")
    monkeypatch.setenv("CSRF_TRUSTED_ORIGINS", "https://example.com")
    import config.settings.prod as prod_settings

    importlib.reload(prod_settings)
    assert prod_settings.TWO_FACTOR_ENABLED is True

    # 2. Startup warning is logged when DEBUG=False and TWO_FACTOR_ENABLED=False
    settings.DEBUG = False
    settings.TWO_FACTOR_ENABLED = False
    with caplog.at_level(logging.WARNING, logger="accounts.security"):
        warn_if_two_factor_disabled()
    assert any("TWO_FACTOR_ENABLED is False while DEBUG=False" in m for m in caplog.messages)

    # 3. No warning when TWO_FACTOR_ENABLED=True
    caplog.clear()
    settings.TWO_FACTOR_ENABLED = True
    with caplog.at_level(logging.WARNING, logger="accounts.security"):
        warn_if_two_factor_disabled()
    assert not caplog.messages
