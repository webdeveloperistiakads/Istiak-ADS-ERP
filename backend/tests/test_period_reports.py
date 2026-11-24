import pytest

from core.tenancy import tenant_context
from notifications.models import Notification
from reports.models import PeriodReport
from tests.conftest import csrf_client, make_employee, signed_in
from tests.test_reports import attendance, draft, meeting, send, submit

pytestmark = pytest.mark.django_db
WEEK = "weekly:2026-11-09:IA-0001"


@pytest.fixture
def periods(reporting, monkeypatch):
    import datetime as dt

    from reports import periods

    monkeypatch.setattr(periods, "business_today", lambda: dt.date(2026, 11, 17))
    return reporting


def daily(client, employee, day, **changes):
    attendance(employee, day)
    return submit(client, draft(client, date=day, **changes).json()).json()


def generate(client, kind="weekly", date="2026-11-12", **extra):
    body = {"kind": kind, "from": date, **extra}
    return send(client, "POST", "/api/v1/me/reports/periods/generate", body)


def save(client, report, **changes):
    body = {
        "editedSummary": report["editedSummary"],
        "reviewed": True,
        "acknowledgedIncomplete": True,
    }
    body.update(changes)
    return send(client, "PUT", f"/api/v1/me/reports/periods/{report['id']}", body)


def finish(client, report):
    return send(client, "POST", f"/api/v1/me/reports/periods/{report['id']}/submit")


CALLS = [
    ("POST", "/api/v1/me/reports/periods/generate"),
    ("PUT", f"/api/v1/me/reports/periods/{WEEK}"),
    ("POST", f"/api/v1/me/reports/periods/{WEEK}/submit"),
]


@pytest.mark.parametrize("method,path", CALLS)
def test_signed_out_is_401(method, path):
    assert send(csrf_client(), method, path).status_code == 401


@pytest.mark.parametrize("method,path", CALLS)
def test_admin_is_403(periods, method, path):
    _, admin, _ = periods
    assert send(signed_in(admin), method, path).status_code == 403


def test_missing_period_is_404(periods):
    own = signed_in(periods[2].user)
    fake = {"id": WEEK, "editedSummary": []}
    assert save(own, fake).status_code == 404
    assert finish(own, fake).status_code == 404
    assert own.get(f"/api/v1/reports/{WEEK}").status_code == 404


def test_open_or_empty_periods_are_rejected(periods):
    own = signed_in(periods[2].user)
    assert generate(own, date="2026-11-17").status_code == 422  # week ends 22 Nov
    assert generate(own, kind="monthly", date="2026-11-01").status_code == 422
    assert generate(own).status_code == 422  # no submitted daily report yet
    assert generate(own, kind="yearly").status_code == 422
    assert generate(own, extra=1).status_code == 422


def test_draft_built_from_submitted_dailies_and_meetings(periods):
    company, _, employee = periods
    own = signed_in(employee.user)
    attendance(employee, "2026-11-10")
    assert meeting(own, date="2026-11-10", title="Shapla review").status_code == 201
    first = submit(own, draft(own, date="2026-11-10", dayNote="Pixel blocked").json()).json()
    daily(own, employee, "2026-11-11", done=[{"id": "d1", "text": "client  DELIVERY"}])
    draft(own, date="2026-11-12")  # unsubmitted drafts are not sources
    response = generate(own)
    assert response.status_code == 201
    body = response.json()
    assert body["id"] == WEEK and body["status"] == "draft"
    assert (body["from"], body["to"]) == ("2026-11-09", "2026-11-15")
    assert body["sourceReportIds"] == [first["id"], "2026-11-11-IA-0001"]
    assert body["generatedSummary"] == body["editedSummary"]
    sections = {s["id"]: s["lines"] for s in body["generatedSummary"]}
    assert list(sections) == [
        "totals",
        "done",
        "upcoming",
        "meetings",
        "time",
        "highlights",
        "risks",
    ]
    assert sections["done"] == ["client  DELIVERY"]  # case/space duplicates collapse
    assert sections["meetings"] == ["2026-11-10: Shapla review"]
    assert "2026-11-10: Pixel blocked" in sections["risks"]
    # Fri is the weekly off: six expected days, two submitted.
    assert body["coverage"]["expected"] == 6 and body["coverage"]["submitted"] == 2
    assert "2026-11-12" in body["coverage"]["missingDates"]
    assert body["totals"]["meetingSeconds"] == first["time"]["meetingSeconds"] > 0
    with tenant_context(company):
        ready_notifs = Notification.objects.filter(
            audience="employee", event_key__startswith="period-ready"
        )
        assert ready_notifs.count() == 1
    edited = [dict(s, lines=["Mine"]) for s in body["editedSummary"]]
    assert save(own, body, editedSummary=edited, reviewed=False).status_code == 200
    again = generate(own).json()  # without regenerate the edits survive
    assert again["editedSummary"] == edited
    fresh = generate(own, regenerate=True).json()
    assert fresh["editedSummary"] == body["generatedSummary"] and not fresh["reviewed"]


def test_seven_distinct_sections_required(periods):
    own = signed_in(periods[2].user)
    daily(own, periods[2], "2026-11-10")
    body = generate(own).json()
    sections = body["editedSummary"]
    assert save(own, body, editedSummary=sections[:6]).status_code == 422
    assert save(own, body, editedSummary=[sections[0]] * 7).status_code == 422
    blank = [dict(sections[0], heading="  ")] + sections[1:]
    assert save(own, body, editedSummary=blank).status_code == 422


def test_own_only_and_admin_sees_submitted(periods):
    company, admin, employee = periods
    peer = make_employee(company, "IA-0002", "reports.peer")
    own, other, boss = signed_in(employee.user), signed_in(peer.user), signed_in(admin)
    daily(own, employee, "2026-11-10")
    body = generate(own).json()
    assert other.get(f"/api/v1/reports/{WEEK}").status_code == 404
    assert save(other, body).status_code == 404
    assert finish(other, body).status_code == 404
    assert other.get("/api/v1/me/reports?employeeId=IA-0001").json()["total"] == 0
    assert own.get("/api/v1/me/reports?kind=weekly").json()["items"][0]["id"] == WEEK
    assert own.get("/api/v1/me/reports?kind=daily").json()["total"] == 1
    assert own.get("/api/v1/me/reports").json()["total"] == 2
    assert boss.get(f"/api/v1/reports/{WEEK}").status_code == 404  # drafts stay private
    assert boss.get("/api/v1/admin/reports?kind=weekly").json()["total"] == 0
    save(own, body)
    submitted = finish(own, body).json()
    assert boss.get(f"/api/v1/reports/{WEEK}").json() == submitted
    assert boss.get("/api/v1/admin/reports?kind=weekly").json()["items"] == [submitted]


def test_submit_once_after_review_with_current_sources(periods):
    company, _, employee = periods
    own = signed_in(employee.user)
    daily(own, employee, "2026-11-10")
    body = generate(own).json()
    assert finish(own, body).status_code == 422  # not reviewed
    save(own, body, acknowledgedIncomplete=False)
    assert finish(own, body).status_code == 422  # missing days not acknowledged
    save(own, body)
    daily(own, employee, "2026-11-11")
    assert finish(own, body).status_code == 409  # sources changed: regenerate first
    body = generate(own, regenerate=True).json()
    save(own, body)
    response = finish(own, body)
    assert response.status_code == 200
    done = response.json()
    assert done["status"] == "submitted" and done["submittedAt"]
    assert done["pdf"]["fileName"] == "IstiakAds_WeeklyReport_reports.employee_2026-11-09.pdf"
    assert finish(own, body).json() == done  # replay is a read
    assert save(own, body).status_code == 409
    assert generate(own, regenerate=True).json() == done
    daily(own, employee, "2026-11-12")
    assert finish(own, body).json() == done
    with tenant_context(company):
        assert PeriodReport.objects.get().status == "submitted"
        assert (
            Notification.objects.filter(audience="admin", event_key__startswith="period-").count()
            == 1
        )


def test_monthly_uses_the_whole_closed_month(periods):
    own = signed_in(periods[2].user)
    daily(own, periods[2], "2026-10-05")
    body = generate(own, kind="monthly", date="2026-10-20").json()
    assert body["id"] == "monthly:2026-10-01:IA-0001"
    assert (body["from"], body["to"]) == ("2026-10-01", "2026-10-31")
    assert body["coverage"] == {
        "submitted": 1,
        "expected": 26,
        "missingDates": body["coverage"]["missingDates"],
    }
    assert len(body["coverage"]["missingDates"]) == 25
    save(own, body)
    assert finish(own, body).json()["pdf"]["fileName"].startswith("IstiakAds_MonthlyReport_")
