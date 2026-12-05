"""Backup-code replacement under concurrency, using actual PostgreSQL row locks."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from types import SimpleNamespace

import pytest
from django.db import connection, connections, transaction
from django.test import Client
from django.utils import timezone

from accounts import twofactor
from accounts.models import AuthChallenge, BackupCodeGeneration
from tests.conftest import make_employee, post
from tests.test_backup_codes import REGENERATE, granted_client

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.skipif(connection.vendor != "postgresql", reason="Requires PostgreSQL row locks"),
]


@pytest.fixture
def user(company_a):
    return make_employee(company_a, "IA-1301", "race.employee").user


def use(user, code):
    return twofactor.use_backup_code(SimpleNamespace(user=user), code, context="race")


def threaded(call):
    def run():
        try:
            return call()
        finally:
            connections.close_all()

    return run


def must_wait(future):
    Event().wait(1.0)
    assert not future.done(), "the contender did not wait for the lock"


def active_sets(user):
    return BackupCodeGeneration.all_companies.filter(user=user, invalidated_at__isnull=True).count()


@pytest.mark.parametrize("has_set", [True, False], ids=["replacing", "first"])
def test_a_concurrent_regeneration_waits_and_leaves_one_set(user, has_set):
    original = twofactor.issue_backup_codes(user) if has_set else []
    with ThreadPoolExecutor(max_workers=1) as pool:
        with transaction.atomic():
            first = twofactor.issue_backup_codes(user)
            future = pool.submit(threaded(lambda: twofactor.issue_backup_codes(user)))
            must_wait(future)
        second = future.result(timeout=30)
    assert active_sets(user) == 1
    assert not any(use(user, code) for code in original[:2] + first[:2])
    assert use(user, second[0])


def test_many_simultaneous_regenerations_leave_exactly_one_working_set(user):
    twofactor.issue_backup_codes(user)
    barrier = Barrier(4)

    def issue():
        barrier.wait(10)
        return twofactor.issue_backup_codes(user)

    with ThreadPoolExecutor(max_workers=4) as pool:
        sets = [f.result(timeout=60) for f in [pool.submit(threaded(issue)) for _ in range(4)]]
    assert active_sets(user) == 1
    assert sorted(use(user, codes[0]) for codes in sets) == [False, False, False, True]


@pytest.mark.parametrize("commits", [True, False], ids=["commits", "rolls-back"])
def test_a_code_check_during_regeneration_waits_for_its_outcome(user, commits):
    old = twofactor.issue_backup_codes(user)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with transaction.atomic():
            twofactor.issue_backup_codes(user)
            future = pool.submit(threaded(lambda: use(user, old[0])))
            must_wait(future)
            if not commits:
                transaction.set_rollback(True)
        assert future.result(timeout=30) is not commits


def clone(client):
    other = Client(enforce_csrf_checks=True)
    for name, morsel in client.cookies.items():
        other.cookies[name] = morsel.value
    return other


def test_one_grant_cannot_issue_two_sets(user):
    twofactor.issue_backup_codes(user)
    client = granted_client(user)
    clients = [client, clone(client)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        with transaction.atomic():
            twofactor.lock_backup_codes(user)
            futures = [pool.submit(threaded(lambda c=c: post(c, REGENERATE))) for c in clients]
            for future in futures:
                must_wait(future)
        results = [future.result(timeout=60) for future in futures]
    assert sorted(r.status_code for r in results) == [200, 403]
    assert BackupCodeGeneration.all_companies.filter(user=user).count() == 2
    winner = next(r for r in results if r.status_code == 200).json()["backupCodes"]
    assert active_sets(user) == 1 and use(user, winner[0])


def test_regeneration_racing_an_admin_reset_issues_nothing(user):
    twofactor.issue_backup_codes(user)
    client = granted_client(user)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with transaction.atomic():
            twofactor.invalidate_backup_codes(user)
            AuthChallenge.all_companies.filter(user=user).update(revoked_at=timezone.now())
            future = pool.submit(threaded(lambda: post(client, REGENERATE)))
            must_wait(future)
        assert future.result(timeout=30).status_code == 401
    assert active_sets(user) == 0
    assert BackupCodeGeneration.all_companies.filter(user=user).count() == 1
