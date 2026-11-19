import io
import json

import pytest
from django.core.management import call_command

from accounts.models import User
from complaints.models import Complaint, ComplaintStatusEvent
from core.models import Company
from core.tenancy import tenant_context
from notifications.models import Notification, NotificationReceipt
from tests.conftest import csrf_client, make_employee, make_user, signed_in
from tests.test_reports import send

pytestmark = pytest.mark.django_db


@pytest.fixture
def people(company_a):
    admin = make_user(company_a, "office.admin", role="admin")
    author = make_employee(company_a, "IA-0001", "author.one")
    peer = make_employee(company_a, "IA-0002", "peer.two")
    return company_a, admin, author, peer


def complain(client, **changes):
    body = {
        "subject": "AC not working",
        "category": "Facilities",
        "body": "Editing room is 31°C.",
        "taggedIds": [],
        "hideName": False,
    }
    body.update(changes)
    return send(client, "POST", "/api/v1/me/complaints", body)


def only(client, **query):
    params = "&".join(f"{k}={v}" for k, v in query.items())
    return client.get(f"/api/v1/complaints?{params}").json()["items"][0]


CALLS = [
    ("GET", "/api/v1/complaints"),
    ("GET", "/api/v1/complaints/missing"),
    ("POST", "/api/v1/me/complaints"),
    ("GET", "/api/v1/admin/complaints"),
    ("POST", "/api/v1/admin/complaints/missing/messages"),
    ("PATCH", "/api/v1/admin/complaints/missing/status"),
]


@pytest.mark.parametrize("method,path", CALLS + [("GET", "/api/v1/accounts/mentions")])
def test_signed_out_is_401(method, path):
    assert send(csrf_client(), method, path).status_code == 401


@pytest.mark.parametrize("method,path", CALLS)
def test_wrong_role_is_403(people, method, path):
    _, admin, author, _ = people
    user = author.user if "/admin/" in path else admin
    assert send(signed_in(user), method, path).status_code == 403


def test_missing_or_foreign_complaint_is_404(people, company_b):
    _, admin, author, _ = people
    complain(signed_in(author.user))
    foreign = signed_in(make_employee(company_b, "IA-0009", "foreign.one").user)
    foreign_admin = signed_in(make_user(company_b, "foreign.admin", role="admin"))
    public_id = Complaint.all_companies.get().public_id
    assert foreign.get(f"/api/v1/complaints/{public_id}").status_code == 404
    assert foreign.get("/api/v1/complaints").json()["total"] == 0
    path = f"/api/v1/admin/complaints/{public_id}/status"
    assert send(foreign_admin, "PATCH", path, {"resolution": "resolved"}).status_code == 404
    assert signed_in(author.user).get("/api/v1/complaints/missing").status_code == 404
    mentions = signed_in(author.user).get("/api/v1/accounts/mentions").json()
    assert "foreign.admin" not in {m["id"] for m in mentions}  # admins are company-scoped


def test_every_employee_sees_all_but_hidden_name_only_for_admin(people):
    _, admin, author, peer = people
    own = signed_in(author.user)
    sent = complain(own, hideName=True, subject="Hidden one").json()
    assert set(sent) == {"data"} and sent["data"]["employee"]["id"] == "IA-0001"  # MyData
    complain(own, subject="Named one")
    other = signed_in(peer.user)
    page = other.get("/api/v1/complaints").json()
    assert page["total"] == 2 and page["pageSize"] == 10
    hidden = only(other, search="Hidden")
    assert hidden["authorLabel"] == "Anonymous" and not hidden["mine"]
    assert hidden["messages"][0]["authorLabel"] == "Anonymous"
    assert "Author.One" not in json.dumps(hidden) and "IA-0001" not in json.dumps(hidden)
    assert other.get("/api/v1/complaints?search=Author.One").json()["total"] == 1  # named only
    assert only(other, search="Named")["authorLabel"] == "Author.One"
    assert only(own, search="Hidden")["authorLabel"] == "You (hidden)"
    assert own.get("/api/v1/complaints?filter=mine").json()["total"] == 2
    assert other.get("/api/v1/complaints?filter=mine").json()["total"] == 0
    inbox = signed_in(admin).get("/api/v1/admin/complaints").json()["items"]
    row = next(item for item in inbox if item["title"] == "Hidden one")
    assert row["employeeId"] == "IA-0001" and row["hideName"] is True
    assert row["messages"][0]["author"] == "Author.One"


def test_admin_notes_never_reach_employees(people):
    _, admin, author, peer = people
    complain(signed_in(author.user))
    public_id = Complaint.all_companies.get().public_id
    boss = signed_in(admin)
    path = f"/api/v1/admin/complaints/{public_id}/messages"
    note = send(boss, "POST", path, {"body": "Technician at 6:30", "internal": True})
    assert note.status_code == 200  # AdminData
    admin_view = next(c for c in note.json()["complaints"] if c["id"] == public_id)
    assert admin_view["messages"][-1]["internal"] is True
    send(boss, "POST", path, {"body": "Checking now", "internal": False})
    for user in (author.user, peer.user):
        body = signed_in(user).get(f"/api/v1/complaints/{public_id}").json()
        assert [m["body"] for m in body["messages"]] == ["Editing room is 31°C.", "Checking now"]
        assert body["messages"][1]["authorLabel"] == "Office.Admin"
        assert "Technician" not in json.dumps(body) and "internal" not in json.dumps(body)
    assert signed_in(peer.user).get("/api/v1/complaints?search=Technician").json()["total"] == 0


def test_tags_are_cleaned_and_notify_each_tagged_user(people):
    company, admin, author, peer = people
    quiet = make_employee(company, "IA-0003", "quiet.three")
    quiet.user.is_active = False
    quiet.user.save()
    own = signed_in(author.user)
    tags = ["IA-0002", "IA-0002", "office.admin", "IA-0001", "IA-0003", "nobody"]
    complain(own, taggedIds=tags)
    with tenant_context(company):
        complaint = Complaint.objects.get()
        assert complaint.tagged_ids == ["IA-0002", "office.admin", "IA-0003"]
        receipts = NotificationReceipt.objects.filter(
            notification__event_key=f"complaint-tagged:{complaint.public_id}"
        )
        assert sorted(r.user.username for r in receipts) == ["office.admin", "peer.two"]
    tagged = signed_in(peer.user).get("/api/v1/complaints?filter=tagged").json()
    assert tagged["total"] == 1
    assert tagged["items"][0]["tagged"][0] == {"id": "IA-0002", "username": "peer.two"}
    mentions = own.get("/api/v1/accounts/mentions").json()
    assert {"id": "office.admin", "username": "office.admin"}.items() <= mentions[-1].items()
    assert set(mentions[0]) == {"id", "username", "displayName", "role", "active"}


def test_status_is_admin_only_independent_and_notifies(people):
    company, admin, author, _ = people
    complain(signed_in(author.user))
    public_id = Complaint.all_companies.get().public_id
    path = f"/api/v1/admin/complaints/{public_id}/status"
    assert (
        send(signed_in(author.user), "PATCH", path, {"resolution": "resolved"}).status_code == 403
    )
    boss = signed_in(admin)
    assert send(boss, "PATCH", path, {}).status_code == 422
    assert send(boss, "PATCH", path, {"resolution": "closed"}).status_code == 422
    body = send(boss, "PATCH", path, {"resolution": "unsolved", "validity": "invalid"}).json()
    assert (body["resolution"], body["validity"]) == ("unsolved", "invalid")
    assert body["events"][0]["by"] == "office.admin"
    send(boss, "PATCH", path, {"validity": "valid"})
    assert send(boss, "PATCH", path, {"validity": "valid"}).status_code == 200  # no-op
    with tenant_context(company):
        assert ComplaintStatusEvent.objects.count() == 2
        notices = Notification.objects.filter(event_key__startswith="complaint-status:")
        assert notices.count() == 2 and {n.audience for n in notices} == {"employee"}
    public = signed_in(author.user).get(f"/api/v1/complaints/{public_id}").json()
    assert (public["resolution"], public["validity"]) == ("unsolved", "valid")
    assert "events" not in public


def test_demo_complaints_match_the_mock(settings):
    settings.DEBUG = True
    for _ in range(2):
        call_command("seed_demo", stdout=io.StringIO())
    company = Company.objects.get(slug="istiak-ads-demo")
    with tenant_context(company):
        assert Complaint.objects.count() == 25
        anonymous = Complaint.objects.get(public_id="C-0143")
        assert anonymous.author is None and anonymous.hide_name
        assert Complaint.objects.get(public_id="C-0141").resolution == "unsolved"
    rahim = signed_in(User.objects.get(username="rahim.uddin"))
    body = rahim.get("/api/v1/complaints/C-0142").json()
    assert [m["id"] for m in body["messages"]] == ["C-0142-M1", "C-0142-M2"]  # M3 internal
    assert body["messages"][0]["time"] == "16:50"
    hidden = rahim.get("/api/v1/complaints/C-0139").json()
    assert hidden["authorLabel"] == "You (hidden)" and hidden["mine"]


def test_complaint_notifications_follow_settings_toggle(people):
    import datetime as dt

    from core.models import CompanySettings

    company, admin, author, peer = people
    with tenant_context(company):
        CompanySettings.objects.create(
            company=company,
            office_start=dt.time(10),
            office_end=dt.time(19),
            notify_complaints=False,
        )
    complain(signed_in(author.user), taggedIds=["IA-0002"])
    public_id = Complaint.all_companies.get().public_id
    boss = signed_in(admin)
    path = f"/api/v1/admin/complaints/{public_id}/status"
    send(boss, "PATCH", path, {"resolution": "resolved"})
    with tenant_context(company):
        assert not Notification.objects.filter(event_key__contains=public_id).exists()
        CompanySettings.objects.update(notify_complaints=True)
    send(boss, "PATCH", path, {"validity": "valid"})
    with tenant_context(company):
        assert Notification.objects.filter(event_key__startswith="complaint-status:").count() == 1
