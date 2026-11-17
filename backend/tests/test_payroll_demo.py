import io

import pytest
from django.core.management import call_command

from core.models import Company
from core.tenancy import tenant_context
from payroll import services
from payroll.models import PayrollMonth, SalaryIncrement
from people.models import Employee

pytestmark = pytest.mark.django_db


def test_demo_increments_historical_bases_and_salary_history(settings):
    settings.DEBUG = True
    for _ in range(2):
        call_command("seed_demo", stdout=io.StringIO())
    company = Company.objects.get(slug="istiak-ads-demo")
    with tenant_context(company):
        employee = Employee.objects.get(employee_code="IA-1024")
        assert SalaryIncrement.objects.count() == 10
        assert PayrollMonth.objects.count() == 0
        assert services.breakdown(employee, "2025-06")["base"] == 24000
        assert services.breakdown(employee, "2025-08")["base"] == 28000
        assert [
            services.breakdown(employee, month)["net"]
            for month in ("2026-08", "2026-09", "2026-10", "2026-11")
        ] == [33200, 32700, 34100, 32233]
