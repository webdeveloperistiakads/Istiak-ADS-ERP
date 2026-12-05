import datetime as dt

from django.utils import timezone

from attendance.models import StellarSyncState, SyncRun
from attendance.sync_queue import enqueue_sync, run_sync_job
from core.models import Job
from tests.conftest import make_user, post, signed_in


def test_real_server_never_imports_the_test_punches(company_a, settings):
    admin = make_user(company_a, "release.sync.admin", role="admin")
    run = enqueue_sync(company_a, actor=admin)  # queued while still in fake mode
    settings.STELLAR_CLIENT = "rams"

    run_sync_job(Job.objects.get(company=company_a))
    run.refresh_from_db()
    assert (run.status, run.safe_error_code) == ("failed", "FakeSyncDisabled")

    refused = post(signed_in(admin), "/api/v1/admin/attendance/sync")
    assert refused.status_code == 409
    assert "Fingerprint page" in refused.json()["message"]
    assert SyncRun.all_companies.filter(company=company_a).count() == 1


def test_shell_status_follows_the_real_fingerprint_sync(company_a, settings):
    settings.STELLAR_CLIENT = "rams"
    client = signed_in(make_user(company_a, "release.shell.admin", role="admin"))
    state = StellarSyncState.all_companies.create(
        company=company_a, last_success_at=timezone.now()
    )
    body = client.get("/api/v1/admin/shell/status").json()
    assert body["scannerOnline"] is True and body["lastSync"]

    state.last_success_at = timezone.now() - dt.timedelta(hours=1)
    state.save()
    body = client.get("/api/v1/admin/shell/status").json()
    assert body["scannerOnline"] is False and body["lastSync"]


def test_passenger_restores_the_api_prefix(monkeypatch):
    import passenger_wsgi

    seen = []
    monkeypatch.setattr(
        passenger_wsgi, "django_application", lambda environ, _: seen.append(dict(environ))
    )
    passenger_wsgi.application({"SCRIPT_NAME": "/api", "PATH_INFO": "/v1/health"}, None)
    passenger_wsgi.application({"SCRIPT_NAME": "", "PATH_INFO": "/api/v1/health"}, None)
    assert [(e["SCRIPT_NAME"], e["PATH_INFO"]) for e in seen] == [("", "/api/v1/health")] * 2
