import datetime as dt

import pytest
from django.db import IntegrityError, transaction

from core.models import AppendOnlyError, AuditEvent, CompanySettings, Job, OutboxEvent
from core.tenancy import TenantContextMissing, tenant_context
from tests.conftest import make_user

pytestmark = pytest.mark.django_db

NINE, SIX = dt.time(9, 0), dt.time(18, 0)


def _settings(company, **overrides):
    values = {"company": company, "office_start": NINE, "office_end": SIX, **overrides}
    return CompanySettings.all_companies.create(**values)


# --- company_settings ----------------------------------------------------------


def test_company_settings_defaults_match_plan(company_a):
    row = _settings(company_a)
    assert (row.grace_minutes, row.lates_per_deduction, row.salary_day_divisor) == (10, 3, 30)
    assert row.point_value == 100 and row.version == 1


def test_company_settings_one_row_per_company(company_a):
    _settings(company_a)
    with pytest.raises(IntegrityError), transaction.atomic():
        _settings(company_a)


@pytest.mark.parametrize(
    "overrides",
    [
        {"office_start": SIX, "office_end": NINE},
        {"grace_minutes": 61},
        {"lates_per_deduction": 0},
        {"salary_day_divisor": 31},
        {"point_value": "0"},
        {"point_value": "100.50"},
        {"sync_interval_minutes": 7},
    ],
)
def test_company_settings_check_constraints(company_a, overrides):
    with pytest.raises(IntegrityError), transaction.atomic():
        _settings(company_a, **overrides)


def test_company_settings_are_tenant_scoped(company_a, company_b):
    _settings(company_a)
    _settings(company_b, grace_minutes=5)
    with tenant_context(company_b):
        assert [r.grace_minutes for r in CompanySettings.objects.all()] == [5]
    with pytest.raises(TenantContextMissing):
        list(CompanySettings.objects.all())


# --- audit_events ----------------------------------------------------------------


def test_audit_event_is_append_only(company_a):
    actor = make_user(company_a, "a.admin", role="admin")
    with tenant_context(company_a):
        event = AuditEvent.objects.create(
            actor_user=actor,
            action="settings.update",
            subject_type="company",
            subject_public_id="settings",
            metadata={"old": 10, "new": 5},
        )
    event.action = "changed"
    with pytest.raises(AppendOnlyError):
        event.save()
    with pytest.raises(AppendOnlyError):
        event.delete()
    assert AuditEvent.all_companies.get(pk=event.pk).action == "settings.update"


def test_audit_actor_must_be_same_company(company_a, company_b):
    foreign_actor = make_user(company_b, "b.admin", role="admin")
    with tenant_context(company_a), pytest.raises(ValueError):
        AuditEvent.objects.create(
            actor_user=foreign_actor, action="x", subject_type="company", subject_public_id="s"
        )


# --- outbox_events ---------------------------------------------------------------


def test_outbox_event_key_is_unique_per_company_and_type(company_a, company_b):
    with tenant_context(company_a):
        OutboxEvent.objects.create(
            event_key="leave:1", type="leave.decided", aggregate_type="leave"
        )
        with pytest.raises(IntegrityError), transaction.atomic():
            OutboxEvent.objects.create(
                event_key="leave:1", type="leave.decided", aggregate_type="leave"
            )
    with tenant_context(company_b):  # same key in another company is fine
        OutboxEvent.objects.create(
            event_key="leave:1", type="leave.decided", aggregate_type="leave"
        )
    assert OutboxEvent.all_companies.count() == 2


def test_outbox_write_rolls_back_with_business_transaction(company_a):
    with tenant_context(company_a):
        with pytest.raises(RuntimeError), transaction.atomic():
            OutboxEvent.objects.create(event_key="k", type="t", aggregate_type="a")
            raise RuntimeError("business step failed")
    assert OutboxEvent.all_companies.count() == 0


# --- jobs ------------------------------------------------------------------------


def test_job_tenant_and_global_rows(company_a):
    tenant_job = Job.objects.create(company=company_a, job_type="attendance.sync")
    global_job = Job.objects.create(job_type="cleanup.sessions")
    assert tenant_job.company_id == company_a.company_id
    assert global_job.company_id is None
    assert (tenant_job.attempts, tenant_job.max_attempts, tenant_job.queue) == (0, 3, "default")


def test_job_attempts_cannot_be_negative(company_a):
    with pytest.raises(IntegrityError), transaction.atomic():
        Job.objects.create(company=company_a, job_type="x", attempts=-1)
