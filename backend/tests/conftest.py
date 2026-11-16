import pytest
from rest_framework.test import APIClient

from accounts.models import User
from core.models import Company


@pytest.fixture
def api():
    return APIClient(enforce_csrf_checks=True)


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
