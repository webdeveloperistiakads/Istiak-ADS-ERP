"""Credentialed CORS for a frontend on another origin (core/cors.py)."""

import pytest
from django.test import Client

from tests.conftest import make_user

SITE = "https://team.istiakads.com"
OTHER = "https://team.istiakads.com.evil.example"


@pytest.fixture
def cross_origin(settings):
    settings.CORS_ALLOWED_ORIGINS = [SITE]
    settings.CSRF_TRUSTED_ORIGINS = [SITE]
    settings.ALLOWED_HOSTS = ["testserver"]


def preflight(client, origin, url="/api/v1/auth/login"):
    return client.options(
        url,
        HTTP_ORIGIN=origin,
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
        HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type,x-xsrf-token",
    )


def test_preflight_allows_the_exact_origin_and_the_csrf_header(api, cross_origin, settings):
    response = preflight(api, SITE)
    assert response.status_code == 204
    assert response["Access-Control-Allow-Origin"] == SITE
    assert response["Access-Control-Allow-Credentials"] == "true"
    assert "Origin" in response["Vary"]
    allowed = response["Access-Control-Allow-Headers"].lower().split(", ")
    csrf_header = settings.CSRF_HEADER_NAME.removeprefix("HTTP_").replace("_", "-").lower()
    assert {csrf_header, "content-type", "idempotency-key"} <= set(allowed)
    assert "PATCH" in response["Access-Control-Allow-Methods"]


@pytest.mark.parametrize("origin", [OTHER, "http://team.istiakads.com", "null", ""])
def test_other_origins_get_no_cors_headers(api, cross_origin, origin):
    response = preflight(api, origin)
    assert not any(name.lower().startswith("access-control-") for name in response.headers)


def test_off_by_default(api, settings):
    assert settings.CORS_ALLOWED_ORIGINS == []
    assert "Access-Control-Allow-Origin" not in preflight(api, SITE)


@pytest.mark.django_db
def test_error_responses_are_readable_by_the_site(api, cross_origin):
    response = api.get("/api/v1/auth/me", HTTP_ORIGIN=SITE)
    assert response.status_code == 401
    assert response["Access-Control-Allow-Origin"] == SITE
    missing = api.get("/api/v1/does-not-exist", HTTP_ORIGIN=SITE)
    assert missing["Access-Control-Allow-Origin"] == SITE


@pytest.mark.django_db
def test_cross_origin_login_uses_the_body_token_and_keeps_csrf(cross_origin, company_a):
    user = make_user(company_a, "cors.admin", role="admin")
    user.credential_ready = True
    user.save(update_fields=["credential_ready"])
    client = Client(enforce_csrf_checks=True)
    credentials = {"username": "cors.admin", "password": "Test@Pass8"}

    def login(token, origin=SITE):
        headers = {"HTTP_ORIGIN": origin}
        if token:
            headers["HTTP_X_XSRF_TOKEN"] = token
        return client.post(
            "/api/v1/auth/login",
            credentials,
            content_type="application/json",
            secure=True,
            **headers,
        )

    token = client.get("/api/v1/auth/csrf", HTTP_ORIGIN=SITE).json()["csrfToken"]
    assert login(None).status_code == 419
    assert login(token, origin=OTHER).status_code == 419
    response = login(token)
    assert response.status_code == 200
    assert response["Access-Control-Allow-Origin"] == SITE
    # Session and CSRF cookies are host-only.
    assert response.cookies["sessionid"]["domain"] == ""
    assert response.cookies["XSRF-TOKEN"]["domain"] == ""
    # Login rotated the secret: the old token fails, a fresh one works.
    stale = client.post(
        "/api/v1/auth/logout",
        {},
        content_type="application/json",
        secure=True,
        HTTP_ORIGIN=SITE,
        HTTP_X_XSRF_TOKEN=token,
    )
    assert stale.status_code == 419
    fresh = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    done = client.post(
        "/api/v1/auth/logout",
        {},
        content_type="application/json",
        secure=True,
        HTTP_ORIGIN=SITE,
        HTTP_X_XSRF_TOKEN=fresh,
    )
    assert done.status_code == 204
