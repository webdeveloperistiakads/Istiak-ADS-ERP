import datetime as dt

import pytest

from attendance.models import BreakEntry, Meeting, SourceCorrectionFlag
from core.tenancy import tenant_context
from reports.time import time_snapshot
from tests.conftest import make_employee, signed_in
from tests.test_reports import DAY, attendance, draft, meeting, send, submit

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    "changes",
    [
        {"title": "  "},
        {"title": "x" * 201},
        {"note": "x" * 1001},
        {"startTime": "12:00", "endTime": "11:00"},
        {"startTime": "09:30"},
        {"endTime": "19:01"},
        {"date": "2026-11-18"},
        {"date": "2024-01-01"},
        {"employeeId": "IA-0002"},
        {"startTime": "23:00", "endTime": "01:00"},
    ],
)
def test_meeting_validation(reporting, changes):
    _, _, employee = reporting
    attendance(employee)
    assert meeting(signed_in(employee.user), **changes).status_code == 422


def test_meeting_needs_real_attendance_and_missing_checkout_stays_unknown(reporting):
    _, _, employee = reporting
    own = signed_in(employee.user)
    assert meeting(own).status_code == 422
    record = attendance(employee)
    record.check_out_at = None
    record.save()
    assert meeting(own).status_code == 422  # past day can't invent its checkout
    attendance(employee, "2026-11-17")
    assert meeting(own, date="2026-11-17").status_code == 200


def test_meeting_idempotency_and_owner_tenant_404(reporting, company_b):
    company, admin, employee = reporting
    peer = make_employee(company, "IA-0002", "meeting.peer")
    foreign = make_employee(company_b, "IA-0001", "meeting.foreign")
    own = signed_in(employee.user)
    attendance(employee)
    payload = {"date": DAY, "title": "Review", "startTime": "11:00", "endTime": "12:00"}
    path = "/api/v1/me/meetings"
    first = send(own, "POST", path, payload, HTTP_IDEMPOTENCY_KEY="intent")
    assert first.status_code == 200
    assert send(own, "POST", path, payload, HTTP_IDEMPOTENCY_KEY="intent").json() == first.json()
    assert (
        send(
            own, "POST", path, {**payload, "title": "Other"}, HTTP_IDEMPOTENCY_KEY="intent"
        ).status_code
        == 409
    )
    for user in (peer.user, foreign.user):
        client = signed_in(user)
        assert send(client, "PATCH", f"{path}/{first.json()['id']}", payload).status_code == 404
        assert client.get(f"{path}?from={DAY}&to={DAY}").json() == []
    assert (
        signed_in(admin)
        .get(f"/api/v1/admin/meetings?employeeId=missing&from={DAY}&to={DAY}")
        .status_code
        == 404
    )
    with tenant_context(company):
        assert Meeting.objects.count() == 1


def test_moving_meeting_to_a_submitted_report_date_is_blocked(reporting):
    _, _, employee = reporting
    own = signed_in(employee.user)
    attendance(employee)
    attendance(employee, "2026-11-15")
    existing = meeting(own).json()
    value = draft(own, date="2026-11-15").json()
    assert submit(own, value).status_code == 200
    assert (
        send(
            own,
            "PATCH",
            f"/api/v1/me/meetings/{existing['id']}",
            {
                "date": "2026-11-15",
                "title": "Moved",
                "startTime": "11:00",
                "endTime": "12:00",
            },
        ).status_code
        == 409
    )


def test_time_unions_overlapping_meetings_and_subtracts_breaks_once(reporting):
    company, _, employee = reporting
    own = signed_in(employee.user)
    attendance(employee)
    assert meeting(own, startTime="11:00", endTime="12:00").status_code == 200
    assert meeting(own, startTime="11:30", endTime="12:30").status_code == 200
    with tenant_context(company):
        BreakEntry.objects.create(
            public_id="break",
            employee=employee,
            version=2,
            started_at=dt.datetime(2026, 11, 16, 5, 45, tzinfo=dt.UTC),
            ended_at=dt.datetime(2026, 11, 16, 6, 15, tzinfo=dt.UTC),
        )
        time = time_snapshot(employee, dt.date(2026, 11, 16))
        assert time["grossSeconds"] == 9 * 3600
        assert time["breakSeconds"] == 1800
        assert time["workingSeconds"] == 9 * 3600 - 1800
        assert time["meetingSeconds"] == 3600
        assert len(time["meetings"]) == 2
    frozen = submit(own, draft(own).json()).json()
    assert frozen["time"] == time


def test_provider_correction_flags_submitted_report_and_preserves_snapshot(reporting):
    from attendance.stellar import FakeStellarClient, Punch
    from attendance.sync import sync_company

    company, _, employee = reporting
    employee.fingerprint_id = "fp"
    employee.save()
    original = attendance(employee)
    own = signed_in(employee.user)
    frozen = submit(own, draft(own).json()).json()
    sync_company(
        company,
        FakeStellarClient(
            [Punch("fp", dt.datetime(2026, 11, 16, 3, tzinfo=dt.UTC), event_id="correction")]
        ),
    )
    original.refresh_from_db()
    assert original.check_in_at.hour == 4
    assert own.get(f"/api/v1/reports/{frozen['id']}").json() == frozen
    with tenant_context(company):
        assert SourceCorrectionFlag.objects.get().report.public_id == frozen["id"]
