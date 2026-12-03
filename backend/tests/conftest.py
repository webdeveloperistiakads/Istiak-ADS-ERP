import pytest
from rest_framework.test import APIClient

from accounts.models import User
from core.models import Company


@pytest.fixture(autouse=True)
def stellar_state(settings, tmp_path):
    """Each test gets its own RAMS rate-limit and heartbeat files."""
    settings.STELLAR_STATE_DIR = str(tmp_path / "stellar")


@pytest.fixture
def api():
    return APIClient(enforce_csrf_checks=True)


@pytest.fixture
def payroll(company_a, monkeypatch):
    import datetime as dt

    from payroll import services

    monkeypatch.setattr(services, "business_today", lambda: dt.date(2026, 11, 17))
    admin = make_user(company_a, "payroll.admin", role="admin")
    employee = make_employee(company_a, "IA-0001", "payroll.employee")
    return company_a, admin, employee


@pytest.fixture
def reporting(company_a, monkeypatch):
    import datetime as dt

    from django.utils import timezone

    from reports import services

    now = dt.datetime(2026, 11, 17, 15, tzinfo=dt.UTC)
    monkeypatch.setattr(timezone, "now", lambda: now)
    monkeypatch.setattr(services, "business_today", lambda: now.date())
    admin = make_user(company_a, "reports.admin", role="admin")
    employee = make_employee(company_a, "IA-0001", "reports.employee")
    return company_a, admin, employee


@pytest.fixture
def company_a(db):
    return Company.objects.create(name="Company A", slug="company-a")


@pytest.fixture
def company_b(db):
    return Company.objects.create(name="Company B", slug="company-b")


def make_user(company, username, role="employee"):
    return User.objects.create_user(
        company=company,
        username=username,
        password="Test@Pass8",
        full_name=username.title(),
        role=role,
    )


def csrf_client():
    """A browser-like client: real session cookie, CSRF enforced, token sent as X-XSRF-TOKEN."""
    from django.test import Client

    client = Client(enforce_csrf_checks=True)
    client.get("/api/v1/auth/csrf")
    return client


def csrf_headers(client) -> dict:
    return {"HTTP_X_XSRF_TOKEN": client.cookies["XSRF-TOKEN"].value}


def post(client, url, data=None):
    client.get("/api/v1/auth/csrf")  # login rotates the token; refresh it like the SPA would
    return client.post(url, data or {}, content_type="application/json", **csrf_headers(client))


def signed_in(user, step="done"):
    """A client whose session finished sign-in up to `step` (2FA itself arrives in B2b)."""
    import datetime

    from django.utils import timezone

    from accounts.authentication import CHALLENGE_KEY
    from accounts.models import AuthChallenge

    client = csrf_client()
    client.force_login(user)
    session = client.session
    challenge = AuthChallenge.all_companies.create(
        company_id=user.company_id,
        user=user,
        session_key=session.session_key,
        purpose="login",
        step=step,
        expires_at=timezone.now() + datetime.timedelta(minutes=10),
        completed_at=timezone.now() if step == "done" else None,
    )
    session[CHALLENGE_KEY] = challenge.pk
    session.save()
    return client


def make_employee(company, code, username, *, role="employee"):
    """A department, job role, login and employee profile in `company`."""
    import datetime

    from people.models import Department, Employee, JobRole

    department, _ = Department.all_companies.get_or_create(
        company=company,
        public_id="dept-x",
        defaults={"name": "Dept X", "normalized_name": "dept x"},
    )
    job_role, _ = JobRole.all_companies.get_or_create(
        company=company,
        public_id="role-x",
        defaults={"name": "Role X", "normalized_name": "role x", "department": department},
    )
    user = make_user(company, username, role=role)
    return Employee.all_companies.create(
        company=company,
        employee_code=code,
        user=user,
        department=department,
        job_role=job_role,
        joining_date=datetime.date(2025, 1, 1),
        base_salary=30000,
        office_start=datetime.time(10),
        office_end=datetime.time(19),
        working_hours=8,
        weekly_off=["fri"],
    )
