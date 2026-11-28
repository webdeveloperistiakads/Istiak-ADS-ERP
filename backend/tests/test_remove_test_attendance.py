"""`remove_test_attendance`: touches only the listed rows of the named employee."""

import datetime as dt

import pytest
from django.core.management import CommandError, call_command

from attendance.models import AttendancePunch, AttendanceRecord, OvertimeEntry
from attendance.sync import rederive_attendance_for_day
from core.tenancy import tenant_context
from tests.conftest import make_employee

pytestmark = pytest.mark.django_db

DAY = dt.date(2026, 11, 23)


def seed(company, code, username):
    """One employee with two punches that derive a record and an overtime entry."""
    employee = make_employee(company, code, username)
    employee.office_end = dt.time(19, 0)
    employee.save()
    with tenant_context(company):
        punches = [
            AttendancePunch.objects.create(
                company=company,
                employee=employee,
                provider_person_id=code,
                punched_at=dt.datetime(2026, 11, 23, hour, 0, tzinfo=dt.UTC),
            )
            for hour in (4, 14)
        ]
        record = rederive_attendance_for_day(company, employee, DAY)
        overtime = OvertimeEntry.objects.get(attendance_record=record)
    return employee, punches, record, overtime


def run(company, employee, punches, record, overtime, *flags):
    call_command(
        "remove_test_attendance",
        *("--company", company.slug, "--employee", employee.employee_code),
        *("--punches", *(str(p.pk) for p in punches)),
        *("--records", str(record.pk), "--overtime", str(overtime.pk)),
        *flags,
    )


def counts():
    return (
        AttendancePunch.all_companies.count(),
        AttendancePunch.all_companies.filter(employee__isnull=True).count(),
        AttendanceRecord.all_companies.count(),
        OvertimeEntry.all_companies.count(),
    )


def test_dry_run_writes_nothing_then_apply_touches_only_listed_rows(company_a):
    target = seed(company_a, "IA-9901", "demo.employee")
    seed(company_a, "IA-0002", "real.employee")

    run(company_a, *target)
    assert counts() == (4, 0, 2, 2)

    run(company_a, *target, "--apply")
    assert counts() == (4, 2, 1, 1)
    assert not AttendanceRecord.all_companies.filter(employee=target[0]).exists()


def test_refuses_rows_of_another_employee(company_a):
    employee, punches, record, overtime = seed(company_a, "IA-9901", "demo.employee")
    other = seed(company_a, "IA-0002", "real.employee")

    with pytest.raises(CommandError):
        run(company_a, employee, punches, other[2], overtime, "--apply")
    assert counts() == (4, 0, 2, 2)
