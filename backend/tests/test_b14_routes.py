"""B14 supplemental routes: queued sync, shell status and authenticator move."""

import datetime as dt
import time

import pyotp
import pytest
from django.core.management import call_command
from django.utils import timezone

from accounts import twofactor
from accounts.crypto import decrypt
from accounts.models import AuthChallenge, TotpCredential
from attendance.models import SyncRun
from attendance.policy import local_time
from complaints.models import Complaint
from core.models import Job
from tests.conftest import csrf_headers, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db


def post_json(client, path, data=None, **extra):
    client.get("/api/v1/auth/csrf")  # login rotates the token
    return client.post(
        path,
        data or {},
        content_type="application/json",
        **csrf_headers(client),
        **extra,
    )


def totp(secret: str) -> str:
    return pyotp.TOTP(secret).at(time.time())


# --- queued attendance sync ---------------------------------------------------------------


def test_sync_enqueues_once_runs_via_command_and_reports_status(company_a):
    admin = make_user(company_a, "b14.admin", role="admin")
    employee = make_employee(company_a, "IA-1001", "b14.employee")
    employee.fingerprint_id = "STL-0428"
    employee.save(update_fields=["fingerprint_id", "updated_at"])
    client = signed_in(admin)

    first = post_json(
        client,
        "/api/v1/admin/attendance/sync",
        HTTP_IDEMPOTENCY_KEY="b14-sync-key",
    )
    assert first.status_code == 202, first.content
    receipt = first.json()
    assert receipt["status"] == "queued" and receipt["id"].startswith("sync-")

    replay = post_json(
        client,
        "/api/v1/admin/attendance/sync",
        HTTP_IDEMPOTENCY_KEY="b14-sync-key",
    )
    assert replay.status_code == 202 and replay.json() == receipt
    assert SyncRun.all_companies.count() == 1 and Job.objects.count() == 1

    queued = client.get(f"/api/v1/admin/attendance/sync-status?id={receipt['id']}")
    assert queued.status_code == 200
    assert queued.json() == {
        "id": receipt["id"],
        "status": "queued",
        "lastSyncAt": None,
        "inserted": 0,
        "duplicates": 0,
        "unmapped": 0,
    }

    call_command("run_jobs", "--queue=integrations", verbosity=0)
    run = SyncRun.all_companies.get(public_id=receipt["id"])
    assert run.status == "succeeded" and run.finished_at is not None
    assert (run.inserted_count, run.duplicate_count, run.unmapped_count) == (4, 0, 1)
    assert not Job.objects.filter(job_type="attendance.sync").exists()

    status = client.get(f"/api/v1/admin/attendance/sync-status?id={receipt['id']}").json()
    assert status["status"] == "succeeded"
    assert status["lastSyncAt"] == run.finished_at.isoformat()
    assert (status["inserted"], status["duplicates"], status["unmapped"]) == (4, 0, 1)
    assert "error" not in status

    assert_error(
        client.get("/api/v1/admin/attendance/sync-status"),
        422,
        "validation",
    )
    assert_error(
        client.get("/api/v1/admin/attendance/sync-status?id=sync-missing"),
        404,
        "not_found",
    )


def test_sync_status_is_tenant_scoped(company_a, company_b):
    admin = make_user(company_a, "b14.scoped.admin", role="admin")
    SyncRun.all_companies.create(
        company=company_b,
        public_id="sync-company-b",
        status="queued",
        started_at=timezone.now(),
    )
    client = signed_in(admin)
    response = client.get("/api/v1/admin/attendance/sync-status?id=sync-company-b")
    assert_error(response, 404, "not_found")


# --- shell status -------------------------------------------------------------------------


def test_shell_status_uses_last_success_and_open_complaints(company_a, settings):
    admin = make_user(company_a, "b14.shell.admin", role="admin")
    author = make_user(company_a, "b14.shell.author", role="employee")
    for public_id, resolution in (
        ("b14-review", "review"),
        ("b14-unsolved", "unsolved"),
        ("b14-resolved", "resolved"),
    ):
        Complaint.all_companies.create(
            company=company_a,
            public_id=public_id,
            author=author,
            title=public_id,
            category="Other",
            body="Body",
            raised_at=timezone.now(),
            resolution=resolution,
        )
    finished = dt.datetime(2026, 11, 18, 5, 20, tzinfo=dt.UTC)
    SyncRun.all_companies.create(
        company=company_a,
        public_id="sync-last-success",
        status="succeeded",
        started_at=finished,
        finished_at=finished,
    )
    client = signed_in(admin)
    body = client.get("/api/v1/admin/shell/status").json()
    assert set(body) == {"scannerOnline", "lastSync", "openComplaints"}
    assert body["openComplaints"] == 2
    assert body["lastSync"] == local_time(finished).strftime("%H:%M")
    assert body["scannerOnline"] == (settings.STELLAR_CLIENT == "fake")


# --- authenticator move -------------------------------------------------------------------


def _employee_with_totp(company, code, username):
    employee = make_employee(company, code, username)
    return employee.user, pyotp.random_base32()


def test_move_keeps_old_authenticator_until_new_totp_is_confirmed(company_a):
    user, old_secret = _employee_with_totp(company_a, "IA-1002", "b14.move.employee")
    twofactor.set_confirmed_secret(user, old_secret)
    client = signed_in(user)
    AuthChallenge.all_companies.filter(user=user).update(
        reauth_purpose="authenticator_move",
        reauth_expires_at=timezone.now() + dt.timedelta(minutes=5),
    )

    started = post(client, "/api/v1/me/security/authenticator/move")
    assert started.status_code == 200, started.content
    assert set(started.json()) == {"data"}
    challenge = AuthChallenge.all_companies.get(user=user)
    assert challenge.step == "two_factor_setup"
    assert challenge.reauth_purpose == "" and challenge.reauth_expires_at is None

    cred = TotpCredential.all_companies.get(user=user)
    assert decrypt(cred.secret_encrypted) == old_secret  # old authenticator still live

    setup = client.get("/api/v1/auth/two-factor/setup").json()
    new_secret = setup["setupKey"].replace(" ", "")
    assert new_secret != old_secret
    assert decrypt(TotpCredential.all_companies.get(user=user).secret_encrypted) == old_secret

    confirmed = post(client, "/api/v1/auth/two-factor/confirm", {"code": totp(new_secret)})
    assert confirmed.status_code == 200, confirmed.content
    assert decrypt(TotpCredential.all_companies.get(user=user).secret_encrypted) == new_secret


def test_move_requires_reauth_and_employee_role(company_a):
    user, secret = _employee_with_totp(company_a, "IA-1003", "b14.noreauth.employee")
    twofactor.set_confirmed_secret(user, secret)
    client = signed_in(user)
    assert_error(post(client, "/api/v1/me/security/authenticator/move"), 403, "forbidden")

    admin = make_user(company_a, "b14.noreauth.admin", role="admin")
    twofactor.set_confirmed_secret(admin, pyotp.random_base32())
    admin_client = signed_in(admin)
    AuthChallenge.all_companies.filter(user=admin).update(
        reauth_purpose="authenticator_move",
        reauth_expires_at=timezone.now() + dt.timedelta(minutes=5),
    )
    assert_error(post(admin_client, "/api/v1/me/security/authenticator/move"), 403, "forbidden")
    assert AuthChallenge.all_companies.get(user=admin).reauth_purpose == "authenticator_move"
