import datetime as dt
import io

import pytest
from django.core.management import call_command

from attendance.models import BreakEntry
from complaints.models import ComplaintDraft
from core.tenancy import tenant_context
from notifications.models import Notification, NotificationReceipt
from notifications.services import notify
from tests.conftest import csrf_client, make_employee, signed_in
from tests.test_breaks import lunch, start  # noqa: F401 (lunch is a fixture)
from tests.test_reports import send

pytestmark = pytest.mark.django_db


def notice(company, key, users, audience="employee", minutes=0):
    with tenant_context(company):
        row = notify(
            company_id=company.pk,
            event_key=key,
            title=f"Title {key}",
            body=f"Body {key}",
            audience=audience,
            users=users,
        )
        stamp = dt.datetime(2026, 11, 17, 7, tzinfo=dt.UTC) - dt.timedelta(minutes=minutes)
        Notification.objects.filter(pk=row.pk).update(occurred_at=stamp)
        return row.public_id


CALLS = [
    ("GET", "/api/v1/notifications"),
    ("GET", "/api/v1/notifications/unread-count"),
    ("POST", "/api/v1/notifications/read-all"),
    ("POST", "/api/v1/notifications/missing/read"),
    ("GET", "/api/v1/me/complaint-draft"),
    ("PUT", "/api/v1/me/complaint-draft"),
]


@pytest.mark.parametrize("method,path", CALLS)
def test_signed_out_is_401(method, path):
    assert send(csrf_client(), method, path).status_code == 401


@pytest.mark.parametrize("method", ["GET", "PUT"])
def test_admin_has_no_complaint_draft(lunch, method):  # noqa: F811
    _, admin, _, _ = lunch
    assert send(signed_in(admin), method, "/api/v1/me/complaint-draft").status_code == 403


def test_own_notifications_newest_first_with_read_state(lunch):  # noqa: F811
    company, admin, employee, _ = lunch
    peer = make_employee(company, "IA-0002", "notice.peer")
    old = notice(company, "old", [employee.user], minutes=120)
    new = notice(company, "new", [employee.user], minutes=5)
    theirs = notice(company, "theirs", [peer.user])
    boss = notice(company, "boss", [admin], audience="admin")
    own = signed_in(employee.user)
    listed = own.get("/api/v1/notifications").json()
    assert [n["id"] for n in listed] == [new, old]
    assert listed[0] == {
        "id": new,
        "title": "Title new",
        "body": "Body new",
        "when": "5 min ago",
        "read": False,
    }
    assert listed[1]["when"] == "2 h ago"
    assert own.get("/api/v1/notifications?page=2").json() == []
    assert own.get("/api/v1/notifications?page=0").status_code == 422
    assert own.get("/api/v1/notifications/unread-count").json() == {"unread": 2}
    assert send(own, "POST", f"/api/v1/notifications/{theirs}/read").status_code == 404
    assert send(own, "POST", f"/api/v1/notifications/{boss}/read").status_code == 404
    marked = send(own, "POST", f"/api/v1/notifications/{old}/read")
    assert marked.status_code == 200 and marked.json()["read"] is True
    assert own.get("/api/v1/notifications/unread-count").json() == {"unread": 1}
    assert [n["id"] for n in signed_in(admin).get("/api/v1/notifications").json()] == [boss]
    assert signed_in(peer.user).get("/api/v1/notifications/unread-count").json()["unread"] == 1


def test_read_all_marks_existing_only(lunch):  # noqa: F811
    company, _, employee, _ = lunch
    own = signed_in(employee.user)
    for key in ("a", "b"):
        notice(company, key, [employee.user])
    assert send(own, "POST", "/api/v1/notifications/read-all", {"x": 1}).status_code == 422
    body = send(own, "POST", "/api/v1/notifications/read-all").json()
    assert len(body) == 2 and all(n["read"] for n in body)
    notice(company, "later", [employee.user])
    assert own.get("/api/v1/notifications/unread-count").json() == {"unread": 1}
    with tenant_context(company):
        assert NotificationReceipt.objects.filter(read_at__isnull=True).count() == 1


def test_complaint_draft_save_load_and_cleared_on_send(lunch):  # noqa: F811
    company, _, employee, _ = lunch
    own = signed_in(employee.user)
    assert own.get("/api/v1/me/complaint-draft").json() is None
    empty = {"subject": "", "category": "", "body": "", "taggedIds": [], "hideName": False}
    saved = send(own, "PUT", "/api/v1/me/complaint-draft", empty).json()
    assert saved["data"]["complaintDraft"] == empty  # MyCommandResult
    draft = {**empty, "subject": "  AC  ", "category": "Facilities", "hideName": True}
    send(own, "PUT", "/api/v1/me/complaint-draft", draft)
    assert own.get("/api/v1/me/complaint-draft").json() == {**draft, "subject": "AC"}
    too_long = {**draft, "body": "x" * 2001}
    assert send(own, "PUT", "/api/v1/me/complaint-draft", too_long).status_code == 422
    other = signed_in(make_employee(company, "IA-0002", "draft.peer").user)
    assert other.get("/api/v1/me/complaint-draft").json() is None
    sent = {**draft, "body": "Too warm"}
    assert send(own, "POST", "/api/v1/me/complaints", sent).status_code == 200
    assert own.get("/api/v1/me/complaint-draft").json() is None
    with tenant_context(company):
        assert not ComplaintDraft.objects.exists()


def test_break_start_replay_returns_same_break(lunch):  # noqa: F811
    company, _, employee, clock = lunch
    own = signed_in(employee.user)
    key = {"HTTP_IDEMPOTENCY_KEY": "start-1"}
    first = send(own, "POST", "/api/v1/me/breaks/start", **key).json()
    clock[0] += dt.timedelta(minutes=1)
    again = send(own, "POST", "/api/v1/me/breaks/start", **key)
    assert again.status_code == 200 and again.json()["id"] == first["id"]
    assert send(own, "POST", "/api/v1/me/breaks/start").status_code == 409  # fresh competing start
    send(own, "POST", f"/api/v1/me/breaks/{first['id']}/stop")
    replay = send(own, "POST", "/api/v1/me/breaks/start", **key).json()
    assert replay["id"] == first["id"] and "endedAt" in replay
    with tenant_context(company):
        assert BreakEntry.objects.count() == 1
    assert start(own).status_code == 200  # no key: a new break


def test_reminder_once_after_an_hour(lunch):  # noqa: F811
    company, _, employee, clock = lunch
    own = signed_in(employee.user)
    body = start(own).json()

    def run():
        out = io.StringIO()
        call_command("remind_breaks", "--company", company.slug, stdout=out)
        return out.getvalue()

    clock[0] += dt.timedelta(minutes=59)
    assert "0 break reminders" in run()
    clock[0] += dt.timedelta(minutes=2)
    assert "1 break reminders" in run()
    clock[0] += dt.timedelta(minutes=30)
    assert "0 break reminders" in run()
    listed = own.get("/api/v1/notifications").json()
    assert [n["title"] for n in listed] == ["Still on break"]
    active = own.get("/api/v1/me/breaks/active").json()
    assert active["id"] == body["id"] and active["remindedAt"] == "2026-11-17T08:01:00.000Z"
    assert "endedAt" not in active  # no auto-stop
