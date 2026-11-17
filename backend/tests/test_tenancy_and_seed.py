import datetime as dt

import pytest
from django.core.management import CommandError, call_command
from django.db import IntegrityError
from django.utils import timezone

from accounts.models import User
from attendance.demo import seed_today_checkins
from attendance.models import AttendanceRecord
from attendance.policy import business_tz
from core.access import get_scoped_or_404
from core.models import Company
from core.tenancy import TenantContextMissing, tenant_context
from people.models import Employee
from tests.conftest import make_employee, make_user, post, signed_in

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


def test_seed_demo_creates_frontend_demo_logins(settings, monkeypatch):
    from attendance import breaks

    now = dt.datetime(2026, 11, 17, 7, tzinfo=dt.UTC)
    today = now.astimezone(business_tz()).date()
    monkeypatch.setattr(timezone, "now", lambda: now)
    monkeypatch.setattr(breaks, "business_today", lambda: today)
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

    company = Company.objects.get(slug="istiak-ads-demo")
    active = Employee.all_companies.filter(company=company, status="active", user__is_active=True)
    checkins = AttendanceRecord.all_companies.filter(company=company, work_date=today)
    assert set(checkins.values_list("employee_id", flat=True)) == set(
        active.values_list("pk", flat=True)
    )
    assert checkins.count() == active.count()  # rerunning seed does not duplicate today
    for record in checkins:
        assert record.check_in_at <= now
        assert record.check_in_at.astimezone(business_tz()).date() == today
        assert record.check_out_at is None
        assert record.status == "on_time" and record.source == "seed"

    client = signed_in(users["rahim.uddin"])
    started = post(client, "/api/v1/me/breaks/start")
    assert started.status_code == 201
    stopped = post(client, f"/api/v1/me/breaks/{started.json()['id']}/stop")
    assert stopped.status_code == 200 and stopped.json()["endedAt"]


@pytest.mark.parametrize("utc_hour", [19, 5])  # next Dhaka day, before/after office start
def test_today_checkins_use_business_date_and_only_active_company_employees(
    company_a, company_b, monkeypatch, utc_hour
):
    now = dt.datetime(2026, 11, 17, utc_hour, tzinfo=dt.UTC)
    monkeypatch.setattr(timezone, "now", lambda: now)
    today = now.astimezone(business_tz()).date()
    active = make_employee(company_a, "IA-0001", "seed.active")
    on_leave = make_employee(company_a, "IA-0002", "seed.leave")
    on_leave.status = "on_leave"
    on_leave.save()
    disabled = make_employee(company_a, "IA-0003", "seed.disabled")
    disabled.user.is_active = False
    disabled.user.save()
    make_employee(company_b, "IA-0001", "seed.foreign")
    history = AttendanceRecord.all_companies.create(
        company=company_a,
        employee=active,
        work_date=today - dt.timedelta(days=1),
        status="absent",
        source="provider",
    )
    assert seed_today_checkins(company_a) == 1
    assert seed_today_checkins(company_a) == 1
    record = AttendanceRecord.all_companies.get(company=company_a, work_date=today)
    assert record.employee_id == active.pk
    assert record.check_out_at is None
    assert record.check_in_at == min(
        dt.datetime.combine(today, active.office_start, tzinfo=business_tz()), now
    )
    assert AttendanceRecord.all_companies.filter(work_date=today).count() == 1
    history.refresh_from_db()
    assert history.status == "absent" and history.check_in_at is None


def test_seed_demo_refuses_without_debug(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError):
        call_command("seed_demo")
    assert not User.objects.exists()
