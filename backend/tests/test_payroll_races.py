"""Real row-lock races, runnable with DATABASE_URL pointing to PostgreSQL.

SQLite cannot establish row-lock evidence, so these tests explicitly skip there.
"""

import datetime as dt
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from types import SimpleNamespace

import pytest
from django.db import close_old_connections, connection, connections, transaction
from django.utils import timezone

from attendance import leave
from attendance.models import LeaveRequest
from core.errors import ContractError
from core.tenancy import tenant_context
from kpi import services as kpi
from kpi.models import KpiRule
from payroll import services

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.skipif(connection.vendor != "postgresql", reason="Requires PostgreSQL row locks"),
]


@pytest.mark.parametrize("writer", ["leave", "kpi", "manual"])
@pytest.mark.parametrize("first", ["finalize", "writer"])
def test_finalize_writer_race_has_one_serial_order(payroll, monkeypatch, writer, first):
    company, admin, employee = payroll
    day = dt.date(2026, 10, 5)
    monkeypatch.setattr(kpi, "business_today", lambda: day)
    request = SimpleNamespace(user=admin)
    with tenant_context(company):
        pending_leave = LeaveRequest.objects.create(
            public_id="leave",
            employee=employee,
            from_date=day,
            to_date=day,
            reason="PL",
            requested_at=timezone.now(),
        )
        KpiRule.objects.create(
            public_id="late",
            name="Late",
            event="check_in",
            condition="late_minutes",
            threshold=10,
            direction="deduct",
            points=1,
            max_per_day=3,
            enabled=True,
        )
        candidate = kpi.evaluate_event(
            employee=employee,
            key="late",
            date=day,
            event="check_in",
            condition="late_minutes",
            value=20,
        )[0]

    def write():
        if writer == "leave":
            return leave.decide(request, pending_leave, {"status": "approved", "reason": ""})
        if writer == "kpi":
            return kpi.decide(request, candidate.public_id, {"status": "approved"})
        return kpi.add_manual(
            request,
            {
                "employeeId": employee.employee_code,
                "direction": "reward",
                "points": 1,
                "reason": "Review",
                "notify": False,
            },
            "manual-key",
        )

    started = Event()

    def contender():
        close_old_connections()
        try:
            with tenant_context(company):
                started.set()
                if first == "finalize":
                    try:
                        write()
                    except ContractError as exc:
                        return exc.status_code
                    return 200
                services.finalize(request, "2026-10", "final")
                return 200
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=1) as pool:
        with tenant_context(company), transaction.atomic():
            if first == "finalize":
                services.finalize(request, "2026-10", "final")
            else:
                write()
            future = pool.submit(contender)
            assert started.wait(5)
            # The second transaction cannot finish while the first holds company/month locks.
            assert not Event().wait(0.1) and not future.done()
        assert future.result(timeout=10) == (409 if first == "finalize" else 200)
    with tenant_context(company):
        row = services.breakdown(employee, "2026-10")
        assert row["pointsEarned"] == (1 if writer == "manual" and first == "writer" else 0)
        assert row["pointsDeducted"] == (1 if writer == "kpi" and first == "writer" else 0)
        assert row["paidLeaveDays"] == (1 if writer == "leave" and first == "writer" else 0)
