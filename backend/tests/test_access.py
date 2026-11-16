"""B2a: tenant middleware and 401/403/404 access rules, via test-only views."""

import io

import pytest
from django.core.management import call_command
from django.urls import path
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from config.urls import urlpatterns as real_urlpatterns
from core.access import IsAdmin, IsEmployee, get_owned_or_404
from core.models import AuditEvent, Company
from core.tenancy import tenant_context
from tests.conftest import csrf_client, make_user, signed_in
from tests.test_endpoints import assert_error


class UsersInMyCompany(APIView):
    def get(self, request):
        return Response(sorted(u.username for u in User.scoped.all()))


class AdminOnly(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        return Response({"ok": True})


class EmployeeOnly(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        return Response({"ok": True})


class AuditItem(APIView):
    """Stands in for any own-or-admin resource (owner = actor_user)."""

    def get(self, request, pk):
        event = get_owned_or_404(request, AuditEvent, owner_field="actor_user", pk=pk)
        return Response({"id": event.pk})


urlpatterns = [
    path("t/users", UsersInMyCompany.as_view()),
    path("t/admin", AdminOnly.as_view()),
    path("t/employee", EmployeeOnly.as_view()),
    path("t/audit/<int:pk>", AuditItem.as_view()),
    *real_urlpatterns,
]

pytestmark = [pytest.mark.django_db, pytest.mark.urls(__name__)]


@pytest.fixture
def demo(settings):
    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    settings.DEBUG = False
    return {u.username: u for u in User.objects.all()}


@pytest.fixture
def other_company():
    company = Company.objects.create(name="Other Co", slug="other-co")
    return company, make_user(company, "other.admin", role="admin")


def _event(actor):
    with tenant_context(actor.company_id):
        return AuditEvent.objects.create(
            actor_user=actor, action="x", subject_type="t", subject_public_id="1"
        )


# --- tenant context middleware ----------------------------------------------------------


def test_tenant_context_comes_from_signed_in_users_company(demo, other_company):
    response = signed_in(demo["sadia.karim"]).get("/t/users")
    names = response.json()
    assert len(names) == 28 and {"ayesha.siddika", "rahim.uddin", "sadia.karim"} <= set(names)
    assert "other.admin" not in names
    response = signed_in(other_company[1]).get("/t/users")
    assert response.json() == ["other.admin"]


# --- 401 --------------------------------------------------------------------------------


@pytest.mark.parametrize("url", ["/t/users", "/t/admin", "/t/employee", "/t/audit/1"])
def test_signed_out_is_401(url):
    assert_error(csrf_client().get(url), 401, "unauthenticated")


@pytest.mark.parametrize("step", ["new_password", "two_factor_setup", "backup_codes", "verify"])
def test_unfinished_sign_in_is_401(demo, step):
    assert_error(signed_in(demo["rahim.uddin"], step=step).get("/t/users"), 401, "unauthenticated")


# --- 403 --------------------------------------------------------------------------------


def test_wrong_role_is_403(demo):
    assert_error(signed_in(demo["rahim.uddin"]).get("/t/admin"), 403, "forbidden")
    assert_error(signed_in(demo["sadia.karim"]).get("/t/employee"), 403, "forbidden")
    assert signed_in(demo["sadia.karim"]).get("/t/admin").status_code == 200
    assert signed_in(demo["rahim.uddin"]).get("/t/employee").status_code == 200


def test_disabled_company_is_403(demo):
    client = signed_in(demo["rahim.uddin"])
    Company.objects.update(is_active=False)
    assert_error(client.get("/t/employee"), 403, "forbidden")


# --- 404 --------------------------------------------------------------------------------


def test_employee_reaches_own_row_only(demo):
    own = _event(demo["rahim.uddin"])
    colleague = _event(demo["ayesha.siddika"])
    rahim = signed_in(demo["rahim.uddin"])
    assert rahim.get(f"/t/audit/{own.pk}").json() == {"id": own.pk}
    other = assert_error(rahim.get(f"/t/audit/{colleague.pk}"), 404, "not_found")
    missing = assert_error(rahim.get("/t/audit/999999"), 404, "not_found")
    other.pop("requestId"), missing.pop("requestId")
    assert other == missing


def test_admin_reaches_any_row_in_own_company_only(demo, other_company):
    colleague = _event(demo["rahim.uddin"])
    foreign = _event(other_company[1])
    sadia = signed_in(demo["sadia.karim"])
    assert sadia.get(f"/t/audit/{colleague.pk}").status_code == 200
    assert_error(sadia.get(f"/t/audit/{foreign.pk}"), 404, "not_found")
