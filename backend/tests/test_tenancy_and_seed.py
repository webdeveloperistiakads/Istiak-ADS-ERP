import pytest
from django.core.management import CommandError, call_command
from django.db import IntegrityError

from accounts.models import User
from core.access import get_scoped_or_404
from core.models import Company
from core.tenancy import TenantContextMissing, tenant_context
from tests.conftest import make_user

pytestmark = pytest.mark.django_db


# --- two-company isolation on the tenant base model ------------------------


def test_scoped_query_without_context_fails_closed(company_a):
    make_user(company_a, "a.one")
    with pytest.raises(TenantContextMissing):
        list(User.scoped.all())


def test_each_company_sees_only_its_own_rows(company_a, company_b):
    make_user(company_a, "a.one")
    make_user(company_a, "a.two")
    make_user(company_b, "b.one")

    with tenant_context(company_a):
        assert sorted(u.username for u in User.scoped.all()) == ["a.one", "a.two"]
    with tenant_context(company_b):
        assert [u.username for u in User.scoped.all()] == ["b.one"]
        assert User.scoped.filter(username="a.one").count() == 0


def test_foreign_company_id_is_404_like_missing(company_a, company_b):
    from rest_framework.exceptions import NotFound

    foreign = make_user(company_b, "b.one")
    with tenant_context(company_a):
        with pytest.raises(NotFound):
            get_scoped_or_404(User.scoped.all(), pk=foreign.pk)
        with pytest.raises(NotFound):
            get_scoped_or_404(User.scoped.all(), pk=999_999)
    with tenant_context(company_b):
        assert get_scoped_or_404(User.scoped.all(), pk=foreign.pk) == foreign


def test_scoped_create_uses_context_and_refuses_other_company(company_a, company_b):
    with tenant_context(company_a):
        user = User.scoped.create(username="a.new", full_name="A New", role="employee")
        assert user.company_id == company_a.company_id
        with pytest.raises(TenantContextMissing):
            User.scoped.create(
                username="b.new", full_name="B New", role="employee", company=company_b
            )


def test_context_is_restored_after_block(company_a):
    with tenant_context(company_a):
        pass
    with pytest.raises(TenantContextMissing):
        list(User.scoped.all())


def test_username_is_globally_unique_case_insensitive(company_a, company_b):
    make_user(company_a, "same.name")
    user = User(company=company_b, username="Same.Name", full_name="X", role="employee")
    with pytest.raises(IntegrityError):
        user.save()


def test_passwords_are_argon2_hashed(company_a):
    user = make_user(company_a, "a.hash")
    assert user.password.startswith("argon2")
    assert user.check_password("Test@Pass8")


# --- seed_demo --------------------------------------------------------------


def test_seed_demo_creates_frontend_demo_logins(settings):
    settings.DEBUG = True
    call_command("seed_demo")
    call_command("seed_demo")  # idempotent

    assert Company.objects.filter(slug="istiak-ads-demo").count() == 1
    users = {u.username: u for u in User.objects.all()}
    assert {"sadia.karim", "rahim.uddin", "ayesha.siddika"} <= set(users) and len(users) == 28
    roster_only = users["nusrat.jahan"]
    assert not roster_only.credential_ready and not roster_only.has_usable_password()
    assert users["sadia.karim"].role == "admin"
    assert users["rahim.uddin"].role == "employee"
    assert users["sadia.karim"].check_password("Glass@Sky7")
    assert users["rahim.uddin"].check_password("Ember@Field9")
    assert users["ayesha.siddika"].check_password("Willow@Tide3")
    assert users["ayesha.siddika"].must_change_password
    assert users["ayesha.siddika"].onboarding_completed_at is None
    assert not users["rahim.uddin"].must_change_password


def test_seed_demo_refuses_without_debug(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError):
        call_command("seed_demo")
    assert not User.objects.exists()
