import pytest
from django.test import override_settings
from django.urls import path
from rest_framework import serializers
from rest_framework.exceptions import NotAuthenticated, PermissionDenied, Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from config.urls import urlpatterns as real_urlpatterns
from core.access import IsAdmin

ERROR_KEYS = {"message", "code", "details", "errors", "requestId"}


def assert_error(response, status, code):
    assert response.status_code == status
    body = response.json()
    assert set(body) == ERROR_KEYS
    assert body["code"] == code
    assert body["requestId"] == response["X-Request-ID"]
    return body


# --- health and csrf -------------------------------------------------------


@pytest.mark.django_db
def test_health_returns_only_status(api):
    response = api.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}
    assert response["X-Request-ID"]


@pytest.mark.django_db
def test_health_returns_503_when_database_unavailable(api, monkeypatch):
    from django.db import OperationalError, connection

    def _fail():
        raise OperationalError("down")

    monkeypatch.setattr(connection, "ensure_connection", _fail)
    response = api.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json() == {"status": "error", "database": "unavailable"}


def test_prod_hsts_defaults_off_and_env_configurable(monkeypatch):
    import importlib

    monkeypatch.setenv("DJANGO_ALLOWED_HOSTS", "example.com")
    monkeypatch.setenv("CSRF_TRUSTED_ORIGINS", "https://example.com")
    monkeypatch.delenv("SECURE_HSTS_SECONDS", raising=False)
    monkeypatch.delenv("SECURE_HSTS_INCLUDE_SUBDOMAINS", raising=False)
    monkeypatch.delenv("SECURE_HSTS_PRELOAD", raising=False)

    import config.settings.prod as prod_settings

    importlib.reload(prod_settings)
    assert prod_settings.SECURE_HSTS_SECONDS == 0
    assert prod_settings.SECURE_HSTS_INCLUDE_SUBDOMAINS is False
    assert prod_settings.SECURE_HSTS_PRELOAD is False

    monkeypatch.setenv("SECURE_HSTS_SECONDS", "31536000")
    importlib.reload(prod_settings)
    assert prod_settings.SECURE_HSTS_SECONDS == 31536000


@pytest.mark.django_db
def test_csrf_sets_xsrf_cookie_and_returns_the_token(api):
    response = api.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    assert response.json()["csrfToken"]
    assert response["Cache-Control"] == "no-store"
    cookie = response.cookies["XSRF-TOKEN"]
    assert cookie.value
    assert not cookie["httponly"]
    assert cookie["samesite"] == "Lax"


@pytest.mark.django_db
def test_health_rejects_post_with_contract_error(api):
    assert_error(api.post("/api/v1/health"), 405, "method_not_allowed")


@pytest.mark.django_db
def test_unknown_api_path_is_json_404(api):
    body = assert_error(api.get("/api/v1/does-not-exist"), 404, "not_found")
    assert body["details"] == {} and body["errors"] == {}


# --- error format, via small views mounted only in these tests -------------


class _Input(serializers.Serializer):
    office_start = serializers.CharField()
    items = serializers.ListField(child=serializers.IntegerField())


class ValidateView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        _Input(data=request.data).is_valid(raise_exception=True)
        return Response(status=204)


class RaiseView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    exc = None

    def get(self, request):
        raise self.exc


class AdminOnlyView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        return Response({})

    def post(self, request):
        return Response({})


class BrokenView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        raise RuntimeError("secret internal detail")


urlpatterns = [
    path("t/validate", ValidateView.as_view()),
    path("t/unauth", RaiseView.as_view(exc=NotAuthenticated())),
    path("t/forbidden", RaiseView.as_view(exc=PermissionDenied())),
    path("t/throttled", RaiseView.as_view(exc=Throttled(wait=2.2))),
    path("t/admin", AdminOnlyView.as_view()),
    path("t/broken", BrokenView.as_view()),
    *real_urlpatterns,
]

with_test_urls = override_settings(ROOT_URLCONF=__name__)


@with_test_urls
@pytest.mark.django_db
def test_validation_is_422_with_camel_case_paths(api):
    response = api.post("/t/validate", {"items": [1, "x"]}, format="json")
    body = assert_error(response, 422, "validation")
    assert "officeStart" in body["errors"]
    assert "items.1" in body["errors"]


@with_test_urls
@pytest.mark.django_db
def test_malformed_json_is_422(api):
    response = api.generic("POST", "/t/validate", "{bad", content_type="application/json")
    assert_error(response, 422, "validation")


@with_test_urls
@pytest.mark.django_db
def test_not_authenticated_is_401_not_403(api):
    assert_error(api.get("/t/unauth"), 401, "unauthenticated")
    assert_error(api.get("/t/admin"), 401, "unauthenticated")


@with_test_urls
@pytest.mark.django_db
def test_forbidden_is_403(api):
    assert_error(api.get("/t/forbidden"), 403, "forbidden")


@with_test_urls
@pytest.mark.django_db
def test_wrong_role_is_403_before_lookup(company_a):
    from tests.conftest import make_user, signed_in

    client = signed_in(make_user(company_a, "emp.one"))
    assert_error(client.get("/t/admin"), 403, "forbidden")


@with_test_urls
@pytest.mark.django_db
def test_csrf_failure_is_419(company_a):
    from django.test import Client

    from tests.conftest import make_user

    user = make_user(company_a, "admin.one", role="admin")
    client = Client(enforce_csrf_checks=True)
    client.force_login(user)
    response = client.post("/t/admin", {}, content_type="application/json")
    assert_error(response, 419, "csrf_token_mismatch")


@with_test_urls
@pytest.mark.django_db
def test_throttled_is_429_with_retry_after(api):
    response = api.get("/t/throttled")
    assert_error(response, 429, "rate_limited")
    assert response["Retry-After"] == "3"


@with_test_urls
@pytest.mark.django_db
def test_unexpected_error_is_safe_500(api):
    body = assert_error(api.get("/t/broken"), 500, "internal_error")
    assert "secret" not in str(body)
