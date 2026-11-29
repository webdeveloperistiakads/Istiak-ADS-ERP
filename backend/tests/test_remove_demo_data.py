"""`remove_demo_data`: removes the demo company and IA-9901, and nothing else."""

import datetime as dt

import pytest
from django.core.management import CommandError, call_command
from django.db import connection

from accounts.models import User
from attendance.models import AttendancePunch, AttendanceRecord
from attendance.sync import rederive_attendance_for_day
from core.models import Company
from core.tenancy import tenant_context
from people.models import Employee
from tests.conftest import make_employee

pytestmark = pytest.mark.django_db

DAY = dt.date(2026, 11, 23)


def seed(company, code, username):
    """An employee with one punch and the attendance record derived from it."""
    employee = make_employee(company, code, username)
    with tenant_context(company):
        AttendancePunch.objects.create(
            company=company,
            employee=employee,
            provider_person_id=code,
            punched_at=dt.datetime(2026, 11, 23, 4, 0, tzinfo=dt.UTC),
        )
        rederive_attendance_for_day(company, employee, DAY)
    return employee


def setup_companies(demo_username="demo_employee"):
    real = Company.objects.create(name="Istiak Ads", slug="istiak-ads")
    demo = Company.objects.create(name="Istiak Ads (Demo)", slug="istiak-ads-demo")
    seed(demo, "IA-1001", "demo.person")
    seed(real, "IA-9901", demo_username)
    seed(real, "IA-0002", "real.person")
    return real


def counts():
    return (
        Company.objects.count(),
        Employee.all_companies.count(),
        User.objects.count(),
        AttendancePunch.all_companies.count(),
        AttendanceRecord.all_companies.count(),
    )


def test_dry_run_writes_nothing_then_apply_keeps_real_data():
    real = setup_companies()

    call_command("remove_demo_data")
    assert counts() == (2, 3, 3, 3, 3)

    call_command("remove_demo_data", "--apply")
    connection.check_constraints()
    assert counts() == (1, 1, 1, 1, 1)
    assert Employee.all_companies.get().employee_code == "IA-0002"
    assert AttendancePunch.all_companies.get().company_id == real.pk

    call_command("remove_demo_data", "--apply")  # safe to repeat
    assert counts() == (1, 1, 1, 1, 1)


def test_refuses_when_the_code_belongs_to_another_login():
    setup_companies(demo_username="somebody.real")

    with pytest.raises(CommandError):
        call_command("remove_demo_data", "--apply")
    assert counts() == (2, 3, 3, 3, 3)
