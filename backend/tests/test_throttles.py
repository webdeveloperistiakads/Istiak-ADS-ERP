"""B14: per-user read/write/sync limits return the contract's 429 with Retry-After."""

import pytest
from django.core.cache import cache
from django.test import override_settings

from tests.conftest import make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db


def _limited(settings, scope):
    """Three requests under a 2/min limit on one scope; the third must be throttled."""

    cache.clear()
    rest = settings.REST_FRAMEWORK
    rates = {**rest["DEFAULT_THROTTLE_RATES"], scope: "2/min"}
    return override_settings(REST_FRAMEWORK={**rest, "DEFAULT_THROTTLE_RATES": rates})


def test_read_limit_is_per_user(company_a, settings):
    admin = make_user(company_a, "b14.throttle.admin", role="admin")
    client = signed_in(admin)
    with _limited(settings, "user_read"):
        assert client.get("/api/v1/admin/shell/status").status_code == 200
        assert client.get("/api/v1/admin/shell/status").status_code == 200
        third = client.get("/api/v1/admin/shell/status")
    assert_error(third, 429, "rate_limited")
    assert int(third["Retry-After"]) >= 1
    cache.clear()


def test_write_limit_is_per_user(company_a, settings):
    admin = make_user(company_a, "b14.throttle.writer", role="admin")
    client = signed_in(admin)
    with _limited(settings, "user_write"):
        assert post(client, "/api/v1/notifications/read-all").status_code == 200
        assert post(client, "/api/v1/notifications/read-all").status_code == 200
        third = post(client, "/api/v1/notifications/read-all")
    assert_error(third, 429, "rate_limited")
    assert int(third["Retry-After"]) >= 1
    cache.clear()


def test_sync_limit_is_separate_from_writes(company_a, settings):
    admin = make_user(company_a, "b14.throttle.syncer", role="admin")
    client = signed_in(admin)
    with _limited(settings, "user_sync"):
        assert post(client, "/api/v1/admin/attendance/sync").status_code == 202
        assert post(client, "/api/v1/admin/attendance/sync").status_code == 202
        third = post(client, "/api/v1/admin/attendance/sync")
    assert_error(third, 429, "rate_limited")
    assert int(third["Retry-After"]) >= 1
    cache.clear()


def test_auth_routes_keep_their_own_rules(company_a, settings):
    admin = make_user(company_a, "b14.throttle.auth", role="admin")
    client = signed_in(admin)
    with _limited(settings, "user_read"):
        for _ in range(4):
            assert client.get("/api/v1/auth/me").status_code == 200
    cache.clear()
