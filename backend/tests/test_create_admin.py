"""manage.py create_admin: real company + first admin, password from the environment only."""

import io

import pytest
from django.core.management import CommandError, call_command

from accounts import twofactor
from accounts.models import User
from core.models import Company, CompanySettings
from tests.conftest import csrf_client, csrf_headers

pytestmark = pytest.mark.django_db

FAKE_PASSWORD = "Fake@Test-Pass9"


def run(**options):
    out, err = io.StringIO(), io.StringIO()
    call_command("create_admin", stdout=out, stderr=err, **options)
    return out.getvalue() + err.getvalue()


def test_creates_company_and_admin_that_goes_to_authenticator_setup(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", FAKE_PASSWORD)
    output = run(username="first.admin")

    assert FAKE_PASSWORD not in output
    company = Company.objects.get(slug="istiak-ads")
    assert company.name == "Istiak Ads"
    assert CompanySettings.all_companies.filter(company=company).exists()
    user = User.objects.get(username="first.admin")
    assert user.company_id == company.company_id and user.role == "admin"
    assert user.check_password(FAKE_PASSWORD)
    assert user.must_change_password is False and user.credential_ready is True
    assert not twofactor.has_confirmed_totp(user)

    client = csrf_client()
    client.get("/api/v1/auth/csrf")
    login = client.post(
        "/api/v1/auth/login",
        {"username": "first.admin", "password": FAKE_PASSWORD},
        content_type="application/json",
        **csrf_headers(client),
    )
    assert login.status_code == 200, login.content
    assert login.json()["authStep"] == "two_factor_setup"


def test_refuses_mixed_case_username_and_existing_user(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", FAKE_PASSWORD)
    with pytest.raises(CommandError, match="lowercase"):
        run(username="First_Admin")
    assert not User.objects.exists()

    run(username="first.admin")
    with pytest.raises(CommandError, match="already exists"):
        run(username="first.admin")
    assert Company.objects.filter(slug="istiak-ads").count() == 1


def test_needs_a_password_from_env_or_prompt(monkeypatch):
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    monkeypatch.setattr("sys.stdin", io.StringIO(""))
    with pytest.raises(CommandError, match="ADMIN_PASSWORD"):
        run(username="first.admin")
    assert not User.objects.exists()


def test_warns_without_echoing_a_weak_password(monkeypatch):
    weak = "fake@weak_pass1"
    monkeypatch.setenv("ADMIN_PASSWORD", weak)
    output = run(username="weak.admin")
    assert "does not meet the in-app password rules" in output
    assert weak not in output
