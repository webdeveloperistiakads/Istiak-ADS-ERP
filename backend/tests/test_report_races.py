"""Daily submission versus meeting edit, using actual PostgreSQL row locks."""

import datetime as dt
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from types import SimpleNamespace

import pytest
from django.db import close_old_connections, connection, connections, transaction

from attendance.meetings import save_meeting
from core.errors import ContractError
from core.tenancy import tenant_context
from reports import services
from reports.dto import report_dto
from tests.conftest import signed_in
from tests.test_reports import attendance, draft, meeting

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.skipif(connection.vendor != "postgresql", reason="Requires PostgreSQL row locks"),
]


@pytest.mark.parametrize("first", ["submit", "meeting"])
def test_report_meeting_race_has_one_serial_order(reporting, first):
    company, _, employee = reporting
    attendance(employee)
    own = signed_in(employee.user)
    existing = meeting(own).json()
    value = draft(own).json()
    request = SimpleNamespace(user=employee.user, headers={})
    started = Event()

    def edit():
        save_meeting(
            request,
            employee,
            {
                "date": dt.date(2026, 11, 16),
                "title": "Changed",
                "startTime": dt.time(11),
                "endTime": dt.time(12, 30),
                "note": "",
            },
            existing["id"],
        )

    def contender():
        close_old_connections()
        try:
            with tenant_context(company):
                started.set()
                if first == "submit":
                    try:
                        edit()
                    except ContractError as exc:
                        return exc.status_code
                    return 200
                services.submit(request, employee, value["id"])
                return 200
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=1) as pool:
        with tenant_context(company), transaction.atomic():
            if first == "submit":
                services.submit(request, employee, value["id"])
            else:
                edit()
            future = pool.submit(contender)
            assert started.wait(5)
            Event().wait(0.1)
            assert not future.done()
        assert future.result(timeout=10) == (409 if first == "submit" else 200)
    with tenant_context(company):
        from reports.models import DailyReport

        frozen = report_dto(DailyReport.objects.get(public_id=value["id"]))
        assert frozen["time"]["meetingSeconds"] == (3600 if first == "submit" else 5400)
