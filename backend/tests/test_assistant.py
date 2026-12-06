"""Istiak AI: streaming answers, private chats, allow-listed context and graceful AI failure."""

import datetime as dt
import json

import pytest
from django.conf import settings
from django.core.cache import cache
from django.test import override_settings

from ai.client import AIUnavailable
from assistant import services
from assistant.models import Conversation, Message
from core.tenancy import tenant_context
from tests.conftest import csrf_headers, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

CHAT = "/api/v1/assistant/chat"
CONVERSATIONS = "/api/v1/assistant/conversations"


class FakeClient:
    """No model is called: the fake yields fixed deltas or fails on demand."""

    def __init__(self, chunks=("Hello", " there."), error=False):
        self.chunks = chunks
        self.error = error
        self.calls = []

    def stream(self, system, user):
        self.calls.append((system, user))
        if self.error:
            raise AIUnavailable("offline", "unreachable")
        yield from self.chunks

    def stream_chat(self, messages, tools=None):
        self.calls.append((messages[0]["content"], messages[-1]["content"]))
        if self.error:
            raise AIUnavailable("offline", "unreachable")
        for chunk in self.chunks:
            yield ("content", chunk)


@pytest.fixture
def fake_ai(monkeypatch):
    client = FakeClient()
    monkeypatch.setattr(services, "get_client", lambda: client)
    return client


@pytest.fixture(autouse=True)
def tenant(company_a):
    """Tests create chats directly, so they need the same tenant scope the views get."""
    with tenant_context(company_a.company_id):
        yield


def stream_events(response):
    events = []
    for raw in response.streaming_content:
        for line in raw.decode("utf-8").splitlines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    return events


def call(client, method, path, data=None):
    if method == "GET":
        return client.get(path)
    client.get("/api/v1/auth/csrf")
    return client.generic(
        method,
        path,
        json.dumps(data or {}),
        content_type="application/json",
        **csrf_headers(client),
    )


def test_chat_streams_words_and_stores_both_messages(company_a, fake_ai):
    admin = make_user(company_a, "iris.admin", role="admin")
    response = post(signed_in(admin), CHAT, {"message": "What can you help me with?"})

    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/event-stream")
    events = stream_events(response)
    assert events[0] == {"status": "Thinking…"}
    assert [event["delta"] for event in events if "delta" in event] == ["Hello ", "there."]
    done = events[-1]
    assert done["done"] is True
    assert done["text"] == "Hello there."

    conversation = Conversation.objects.get(public_id=done["conversationId"], user=admin)
    assert list(conversation.messages.values_list("role", "content")) == [
        ("user", "What can you help me with?"),
        ("assistant", "Hello there."),
    ]


def test_chat_continues_existing_conversation_with_history(company_a, fake_ai):
    admin = make_user(company_a, "iris.history", role="admin")
    conversation = Conversation.objects.create(user=admin, title="Old chat")
    Message.objects.create(conversation=conversation, role="user", content="Earlier question")
    Message.objects.create(conversation=conversation, role="assistant", content="Earlier answer")

    response = post(
        signed_in(admin),
        CHAT,
        {"conversationId": str(conversation.public_id), "message": "And now?"},
    )
    assert response.status_code == 200
    stream_events(response)
    system, question = fake_ai.calls[0]
    assert "Earlier question" in system
    assert "Earlier answer" in system
    assert question == "And now?"
    assert conversation.messages.count() == 4


def test_employee_context_excludes_other_peoples_private_data(company_a, fake_ai):
    me = make_employee(company_a, "IA-0001", "iris.me")
    other = make_employee(company_a, "IA-0002", "iris.other")

    response = post(signed_in(me.user), CHAT, {"message": "What is my salary?"})
    assert response.status_code == 200
    stream_events(response)
    system = fake_ai.calls[0][0]

    assert me.user.full_name in system
    assert "baseSalary" in system
    assert other.user.full_name not in system
    assert "colleagues" not in system
    assert "leaderboard" not in system
    assert "backupCodesLeft" not in system
    assert "twoFactor" not in system
    assert "security" not in system


def test_admin_context_has_employee_count_but_no_security_fields(company_a, fake_ai):
    make_employee(company_a, "IA-0001", "iris.one")
    make_employee(company_a, "IA-0002", "iris.two")
    admin = make_user(company_a, "iris.count.admin", role="admin")

    response = post(signed_in(admin), CHAT, {"message": "How many employees do we have?"})
    assert response.status_code == 200
    stream_events(response)
    system = fake_ai.calls[0][0]

    assert '"employeeCount": 2' in system
    assert "backupCodesLeft" not in system
    assert "twoFactor" not in system
    assert "settings" not in system
    assert "resets" not in system


def test_user_cannot_read_delete_or_continue_another_users_chat(company_a, fake_ai):
    victim = make_employee(company_a, "IA-0001", "iris.victim")
    intruder = make_employee(company_a, "IA-0002", "iris.intruder")
    conversation = Conversation.objects.create(user=victim.user, title="Private chat")
    Message.objects.create(conversation=conversation, role="user", content="Secret")
    client = signed_in(intruder.user)
    path = f"{CONVERSATIONS}/{conversation.public_id}"

    assert_error(client.get(path), 404, "not_found")
    assert_error(call(client, "DELETE", path), 404, "not_found")
    assert_error(
        post(client, CHAT, {"conversationId": str(conversation.public_id), "message": "Hi"}),
        404,
        "not_found",
    )
    assert client.get(CONVERSATIONS).json() == []
    assert conversation.messages.count() == 1


def test_disabled_account_is_forbidden_on_every_iris_route(company_a):
    user = make_user(company_a, "iris.disabled", role="admin")
    user.is_active = False
    user.save(update_fields=["is_active"])
    conversation = Conversation.objects.create(user=user, title="Old chat")

    for method, path, data in (
        ("GET", CONVERSATIONS, None),
        ("GET", f"{CONVERSATIONS}/{conversation.public_id}", None),
        ("DELETE", f"{CONVERSATIONS}/{conversation.public_id}", None),
        ("POST", CHAT, {"message": "Hi"}),
    ):
        # A disabled session is ended on the first call, so each route gets a fresh one.
        assert_error(call(signed_in(user), method, path, data), 403, "forbidden")


@pytest.mark.parametrize("message", ["", "   " * 10, None, 42])
def test_invalid_message_is_422(company_a, fake_ai, message):
    admin = make_user(company_a, "iris.invalid", role="admin")
    response = post(signed_in(admin), CHAT, {"message": message})
    assert_error(response, 422, "validation")
    assert "message" in response.json()["errors"]


def test_message_over_2000_characters_is_422(company_a, fake_ai):
    admin = make_user(company_a, "iris.long", role="admin")
    response = post(signed_in(admin), CHAT, {"message": "x" * 2001})
    assert_error(response, 422, "validation")
    assert fake_ai.calls == []


def test_ai_down_streams_offline_message_and_saves_it(company_a, fake_ai):
    fake_ai.error = True
    admin = make_user(company_a, "iris.offline", role="admin")

    response = post(signed_in(admin), CHAT, {"message": "Hello?"})
    assert response.status_code == 200
    events = stream_events(response)
    assert events[-1]["text"] == "Istiak AI is offline right now"
    assert (
        Conversation.objects.get(user=admin).messages.last().content
        == "Istiak AI is offline right now"
    )


def test_chat_is_limited_to_20_messages_per_minute(company_a, fake_ai):
    cache.clear()
    admin = make_user(company_a, "iris.rate", role="admin")
    client = signed_in(admin)
    rates = {**settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], "assistant_chat": "2/min"}
    override = {**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": rates}

    with override_settings(REST_FRAMEWORK=override):
        assert post(client, CHAT, {"message": "one"}).status_code == 200
        assert post(client, CHAT, {"message": "two"}).status_code == 200
        third = post(client, CHAT, {"message": "three"})
        assert_error(third, 429, "rate_limited")
        assert int(third["Retry-After"]) >= 1
    cache.clear()


def test_conversation_list_and_delete_work_for_owner(company_a, fake_ai):
    admin = make_user(company_a, "iris.list", role="admin")
    conversation = Conversation.objects.create(user=admin, title="Keep me")
    other = Conversation.objects.create(user=admin, title="Delete me")
    client = signed_in(admin)

    listing = client.get(CONVERSATIONS).json()
    assert {row["id"] for row in listing} == {str(conversation.public_id), str(other.public_id)}
    detail = client.get(f"{CONVERSATIONS}/{conversation.public_id}").json()
    assert detail["title"] == "Keep me"
    assert detail["messages"] == []

    assert call(client, "DELETE", f"{CONVERSATIONS}/{other.public_id}").status_code == 204
    assert not Conversation.objects.filter(pk=other.pk).exists()


@pytest.mark.parametrize("role", ["admin", "employee"])
def test_patch_is_private_even_for_admins(company_a, role):
    owner = make_user(company_a, "patch.owner")
    other = make_user(company_a, "patch.other", role=role)
    chat = Conversation.objects.create(user=owner, title="Private")
    assert_error(
        call(signed_in(other), "PATCH", f"{CONVERSATIONS}/{chat.public_id}", {"title": "Stolen"}),
        404,
        "not_found",
    )


@pytest.mark.parametrize(
    "payload",
    [
        {"title": ""},
        {"title": "   "},
        {"title": "x" * 81},
        {"title": None},
        {"pinned": "true"},
        {},
        {"unexpected": True},
    ],
)
def test_patch_validation(company_a, payload):
    owner = make_user(company_a, "patch.validation")
    chat = Conversation.objects.create(user=owner)
    assert_error(
        call(signed_in(owner), "PATCH", f"{CONVERSATIONS}/{chat.public_id}", payload),
        422,
        "validation",
    )


def test_rename_pin_unpin_and_ordering(company_a):
    owner = make_user(company_a, "patch.order")
    client = signed_in(owner)
    chats = [Conversation.objects.create(user=owner, title=str(i)) for i in range(3)]

    def patch(chat, payload):
        response = call(client, "PATCH", f"{CONVERSATIONS}/{chat.public_id}", payload)
        assert response.status_code == 200
        return response.json()

    original_date = chats[0].updated_at
    assert patch(chats[0], {"title": "  Renamed  "})["title"] == "Renamed"
    assert patch(chats[0], {"pinned": True})["pinned"] is True
    assert patch(chats[1], {"pinned": True})["pinned"] is True
    assert [r["id"] for r in client.get(CONVERSATIONS).json()] == [
        str(chats[i].public_id) for i in [1, 0, 2]
    ]
    patch(chats[1], {"pinned": False})
    chats[1].refresh_from_db()
    assert chats[1].pinned_at is None
    assert [r["id"] for r in client.get(CONVERSATIONS).json()] == [
        str(chats[i].public_id) for i in [0, 2, 1]
    ]
    chats[0].refresh_from_db()
    assert chats[0].updated_at == original_date


def test_message_bumps_date_and_auto_title_is_clean(company_a, fake_ai):
    owner = make_user(company_a, "patch.message")
    response = post(
        signed_in(owner),
        CHAT,
        {
            "message": (
                "  A question with   whitespace and a long trailing sentence to shorten cleanly  "
            )
        },
    )
    stream_events(response)
    chat = Conversation.objects.get(user=owner)
    assert len(chat.title) <= 40
    assert "  " not in chat.title
    # Step the stored time back so equal clock ticks on Windows cannot hide the bump.
    before = chat.updated_at - dt.timedelta(seconds=1)
    Conversation.objects.filter(pk=chat.pk).update(updated_at=before)
    Message.objects.create(conversation=chat, role="user", content="new")
    chat.refresh_from_db()
    assert chat.updated_at > before


def test_patch_uses_write_throttle(company_a):
    cache.clear()
    owner = make_user(company_a, "patch.throttle")
    chat = Conversation.objects.create(user=owner)
    rates = {**settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], "user_write": "1/min"}
    client = signed_in(owner)
    with override_settings(
        REST_FRAMEWORK={**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": rates}
    ):
        assert (
            call(client, "PATCH", f"{CONVERSATIONS}/{chat.public_id}", {"pinned": True}).status_code
            == 200
        )
        assert_error(
            call(client, "PATCH", f"{CONVERSATIONS}/{chat.public_id}", {"pinned": False}),
            429,
            "rate_limited",
        )
    cache.clear()


# transaction=True: closing the database connection here must not end a test transaction
# (PostgreSQL; SQLite's in-memory test database ignores close).
@pytest.mark.django_db(transaction=True)
def test_disconnect_closes_model_and_preserves_partial_answer(company_a, monkeypatch):
    closed = []

    long_start = "First " + "word " * (services.FLUSH_AFTER_CHARS // 5)

    class SlowClient:
        def stream_chat(self, messages, tools=None):
            try:
                yield ("content", long_start)
                yield ("content", "second ")
            finally:
                closed.append(True)

    monkeypatch.setattr(services, "get_client", lambda: SlowClient())
    owner = make_user(company_a, "iris.cancel")
    response = post(signed_in(owner), CHAT, {"message": "Hello"})
    iterator = iter(response.streaming_content)
    assert b"Thinking" in next(iterator)
    assert b"First " in next(iterator)
    response.close()
    assert closed == [True]
    assert Message.objects.filter(role="assistant").get().content == "First"


def test_word_stream_preserves_markdown_whitespace():
    markdown = "**Title**\n\n- One\n- Two\n\n```py\n    code()\n```"
    assert "".join(services.as_words([markdown[:7], markdown[7:20], markdown[20:]])) == markdown


def _admin_prompt(admin, question="How many employees do we have?"):
    response = post(signed_in(admin), CHAT, {"message": question})
    assert response.status_code == 200
    stream_events(response)


def _headcount_company(company):
    """3 employees in 2 departments: one on approved leave today, one absent, one late;
    plus a disabled login, an open task, a pending leave and a pending overtime."""
    import datetime as dt

    from django.utils import timezone

    from attendance.models import AttendanceRecord, LeaveRequest, OvertimeEntry
    from attendance.policy import business_today, business_tz
    from people.models import Department, Employee
    from tasks.models import Task

    today = business_today()
    people = [make_employee(company, f"IA-000{n}", f"iris.head{n}") for n in (1, 2, 3, 4)]
    Employee.all_companies.filter(pk__in=[p.pk for p in people]).update(weekly_off=[])
    design = Department.all_companies.create(
        company=company, public_id="dept-design", name="Design", normalized_name="design"
    )
    Employee.all_companies.filter(pk=people[2].pk).update(department=design)
    people[3].user.is_active = False
    people[3].user.save(update_fields=["is_active"])

    LeaveRequest.all_companies.create(
        company=company,
        employee=people[0],
        public_id="lv-today",
        from_date=today,
        to_date=today,
        reason="Family",
        status="approved",
        requested_at=timezone.now(),
    )
    LeaveRequest.all_companies.create(
        company=company,
        employee=people[1],
        public_id="lv-next",
        from_date=today + dt.timedelta(days=7),
        to_date=today + dt.timedelta(days=7),
        reason="Trip",
        requested_at=timezone.now(),
    )
    AttendanceRecord.all_companies.create(
        company=company, employee=people[1], work_date=today, status="absent"
    )
    late = AttendanceRecord.all_companies.create(
        company=company,
        employee=people[2],
        work_date=today,
        status="late",
        check_in_at=dt.datetime.combine(today, dt.time(11), tzinfo=business_tz()),
        check_out_at=dt.datetime.combine(today, dt.time(21), tzinfo=business_tz()),
    )
    OvertimeEntry.all_companies.create(
        company=company,
        public_id="ot-1",
        employee=people[2],
        attendance_record=late,
        work_date=today,
        office_end=dt.time(19),
        check_out=dt.time(21),
        reason="Launch",
    )
    for n, status in enumerate(("pending", "done")):
        Task.all_companies.create(
            company=company,
            employee=people[0],
            created_by=people[0].user,
            public_id=f"t-{n}",
            title=f"Task {n}",
            status=status,
            due_date=today,
            original_due=today,
        )
    return people


def test_admin_prompt_has_company_headcount(company_a, company_b, fake_ai):
    people = _headcount_company(company_a)
    make_employee(company_b, "IA-0009", "iris.foreign")  # another company: never counted
    admin = make_user(company_a, "iris.head.admin", role="admin")

    _admin_prompt(admin)
    system = fake_ai.calls[0][0]
    body = system.split("CONTEXT (JSON):\n", 1)[1].strip()
    context, _ = json.JSONDecoder().raw_decode(body)
    counts = context["companyCounts"]

    assert counts["employees"] == {"total": 4, "active": 3, "onLeave": 0, "inactive": 1}
    assert counts["employeesPerDepartment"] == {"Dept X": 3, "Design": 1}
    assert {k: v for k, v in counts["today"].items() if k != "date"} == {
        "present": 1,
        "late": 1,
        "absent": 1,
        "onLeave": 1,
    }
    assert counts["openTasks"] == 1
    assert counts["pendingLeaveRequests"] == 1
    assert counts["pendingOvertimeRequests"] == 1
    # totals only: no employee names, codes or salaries
    for person in people:
        assert person.user.full_name not in system
        assert person.employee_code not in system
    assert "baseSalary" not in system
    assert "30000" not in system


def test_employee_prompt_has_no_company_headcount(company_a, fake_ai):
    people = _headcount_company(company_a)

    _admin_prompt(people[1].user, "How many employees do we have?")
    system = fake_ai.calls[0][0]

    assert "companyCounts" not in system
    assert "employeesPerDepartment" not in system
    assert "pendingLeaveRequests" not in system
    assert people[1].user.full_name in system
    for other in (people[0], people[2], people[3]):
        assert other.user.full_name not in system
        assert other.employee_code not in system
    assert "Family" not in system and "Launch" not in system


def test_chat_endpoint_ignores_client_channel_and_forces_app(company_a, fake_ai):
    employee = make_employee(company_a, "IA-0010", "iris.chan")
    client = signed_in(employee.user)
    response = post(
        client,
        "/api/v1/assistant/chat",
        {"message": "hello iris", "channel": "whatsapp"},
    )
    assert response.status_code == 200
    b"".join(response.streaming_content)
    system = fake_ai.calls[0][0]
    assert "- Channel: app (app | whatsapp)" in system


def test_system_prompt_validates_channel_and_falls_back_to_app(company_a):
    from assistant.models import Conversation
    from assistant.services import system_prompt

    employee = make_employee(company_a, "IA-0011", "iris.chan2")
    convo = Conversation.objects.create(user=employee.user, title="Test")
    assert "- Channel: whatsapp (app | whatsapp)" in system_prompt(
        employee.user, convo, "hi", channel="whatsapp"
    )
    assert "- Channel: app (app | whatsapp)" in system_prompt(
        employee.user, convo, "hi", channel="sms"
    )
