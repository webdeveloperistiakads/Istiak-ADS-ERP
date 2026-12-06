"""Ask Istiak AI -> task drafts -> admin approval -> employee My Tasks (end to end)."""

import datetime as dt
import json
from zoneinfo import ZoneInfo

import pytest

from assistant.deadlines import resolve_deadline
from core.tenancy import tenant_context
from tasks.models import IrisTaskDraft, Task
from tests.conftest import make_employee, signed_in
from tests.test_iris_task_creation import (
    FakeExtractionClient,
    call,
    make_test_employee,
    patch_llm,
    stream_events,
)

pytestmark = pytest.mark.django_db
DHAKA = ZoneInfo("Asia/Dhaka")
# Wednesday 2026-12-02 11:00 in Dhaka
NOW = dt.datetime(2026, 12, 2, 11, 0, tzinfo=DHAKA)


@pytest.fixture(autouse=True)
def company_tenant_context(company_a):
    with tenant_context(company_a):
        yield


def _ask(admin_client, monkeypatch, tasks, message="task: please do these"):
    patch_llm(monkeypatch, FakeExtractionClient(json.dumps({"tasks": tasks})))
    resp = call(admin_client, "POST", "/api/v1/assistant/chat", {"message": message})
    events = stream_events(resp)
    deltas = [e["delta"] for e in events if "delta" in e and '"task_drafts"' in e["delta"]]
    assert deltas, events
    return json.loads(deltas[0])


def _confirm(client, batch, drafts):
    return call(client, "POST", f"/api/v1/iris/task-drafts/{batch}/confirm", {"drafts": drafts})


@pytest.fixture
def team(company_a):
    admin = make_employee(company_a, "IA-2000", "boss", role="admin").user
    rafi = make_test_employee(company_a, "IA-2001", "rafi", full_name="Rafi Ahmed")
    nabila = make_test_employee(company_a, "IA-2002", "nabila", full_name="Nabila Khan")
    return admin, rafi, nabila


RAFI_NABILA = [
    {
        "original_text": (
            "Rafi will fix the checkout error by tomorrow 3 PM because sales are blocked"
        ),
        "improved_title": "Fix checkout error",
        "improved_description": "Fix the checkout error; sales are blocked.",
        "mentions": ["Rafi"],
        "effort_hours": 3,
        "priority": "medium",
        "deadline_text": "tomorrow 3 PM",
    },
    {
        "original_text": "Nabila will update the internal banner next week",
        "improved_title": "Update internal banner",
        "improved_description": "Update the internal banner.",
        "mentions": ["Nabila"],
        "effort_hours": 1,
        "priority": "low",
        "priority_reason": "Cosmetic, no impact on sales.",
        "deadline_text": "next week",
    },
]


def test_two_drafts_priority_deadline_then_approve_only_rafi(team, monkeypatch):
    admin, rafi, nabila = team
    admin_client = signed_in(admin)
    out = _ask(admin_client, monkeypatch, RAFI_NABILA)

    d0, d1 = out["drafts"]
    assert len(out["drafts"]) == 2
    assert d0["assignees"][0]["code"] == "IA-2001" and d1["assignees"][0]["code"] == "IA-2002"
    # "sales are blocked" lifts the checkout fix to high; the banner stays low
    assert d0["priority"] == "high" and d0["priority_reason"]
    assert d1["priority"] == "low"
    # stated deadline: tomorrow 3 PM Dhaka, not guessed
    tomorrow = dt.datetime.now(DHAKA).date() + dt.timedelta(days=1)
    due = dt.datetime.fromisoformat(d0["due_at"])
    assert d0["deadline_source"] == "stated"
    assert (due.date(), due.hour, due.minute) == (tomorrow, 15, 0)
    assert due.utcoffset() == dt.timedelta(hours=6)
    # effort stays separate from the calendar deadline
    assert d0["estimated_minutes"] >= 180
    assert Task.objects.count() == 0  # drafts never create tasks

    resp = _confirm(
        admin_client,
        out["draft_batch_id"],
        [{"index": 0, "title": "Fix checkout error", "assignee_ids": [rafi.id]}],
    )
    assert resp.status_code == 200
    assert Task.objects.count() == 1

    rafi_tasks = call(signed_in(rafi.user), "GET", "/api/v1/me/tasks").json()
    assert [t["title"] for t in rafi_tasks] == ["Fix checkout error"]
    assert rafi_tasks[0]["priority"] == "high" and rafi_tasks[0]["status"] == "pending_activation"
    assert dt.datetime.fromisoformat(rafi_tasks[0]["dueAt"].replace("Z", "+00:00")) == due
    assert call(signed_in(nabila.user), "GET", "/api/v1/me/tasks").json() == []

    batch = IrisTaskDraft.objects.get(id=out["draft_batch_id"])
    assert [d["status"] for d in batch.payload] == ["confirmed", "open"]
    assert batch.status == IrisTaskDraft.Status.OPEN


def test_confirm_is_safe_to_retry_and_double_click(team, monkeypatch):
    admin, rafi, _ = team
    client = signed_in(admin)
    out = _ask(client, monkeypatch, RAFI_NABILA[:1])
    body = [{"index": 0, "title": "Fix checkout error", "assigneeIds": [rafi.id]}]
    first = _confirm(client, out["draft_batch_id"], body)
    second = _confirm(client, out["draft_batch_id"], body)
    assert first.status_code == second.status_code == 200
    assert Task.objects.count() == 1
    assert first.json()["tasks"][0]["id"] == second.json()["tasks"][0]["id"]


def test_camel_case_edits_are_applied(team, monkeypatch):
    admin, rafi, nabila = team
    client = signed_in(admin)
    out = _ask(client, monkeypatch, RAFI_NABILA[:1])
    new_due = (dt.datetime.now(DHAKA) + dt.timedelta(days=3)).replace(
        hour=12, minute=30, second=0, microsecond=0
    )
    resp = _confirm(
        client,
        out["draft_batch_id"],
        [
            {
                "index": 0,
                "title": "Fix checkout (edited)",
                "description": "Edited description",
                "estimatedMinutes": 45,
                "priority": "medium",
                "assigneeIds": [nabila.id],
                "dueAt": new_due.isoformat(),
            }
        ],
    )
    assert resp.status_code == 200
    task = Task.objects.get()
    assert task.employee_id == nabila.id and task.title == "Fix checkout (edited)"
    assert task.estimated_minutes == 45 and task.priority == "medium"
    assert task.due_at == new_due and task.due_date == new_due.date()
    assert str(task.due_time) == "12:30:00"


def test_ambiguous_missing_and_cross_company_assignee(team, company_a, company_b, monkeypatch):
    admin, rafi, _ = team
    make_test_employee(company_a, "IA-2003", "rafiq", full_name="Rafiq Hasan")
    other_co = make_employee(company_b, "IA-2999", "outsider")
    other_co.user.full_name = "Outsider Zed"
    other_co.user.save(update_fields=["full_name"])
    client = signed_in(admin)
    tasks = [
        {**RAFI_NABILA[0], "mentions": ["Rafi"], "deadline_text": None},  # exact token: Rafi
        {**RAFI_NABILA[0], "mentions": ["Raf"], "deadline_text": None},  # only a partial match
        {**RAFI_NABILA[0], "mentions": [], "deadline_text": None},  # nobody named
        {**RAFI_NABILA[0], "mentions": ["Outsider"], "deadline_text": None},  # other company
    ]
    out = _ask(client, monkeypatch, tasks)
    exact, partial, nobody, outsider = out["drafts"]
    assert [a["code"] for a in exact["assignees"]] == ["IA-2001"]
    # a partial match is never auto-assigned; the admin must pick
    assert partial["assignees"] == [] and len(partial["unresolved_mentions"][0]["candidates"]) == 2
    assert nobody["assignees"] == [] and nobody["unresolved_mentions"] == []
    assert outsider["assignees"] == []
    everyone = {c["code"] for u in outsider["unresolved_mentions"] for c in u["candidates"]}
    assert "IA-2999" not in everyone

    # the server refuses to approve without a chosen assignee
    resp = _confirm(client, out["draft_batch_id"], [{"index": 2, "title": "x"}])
    assert resp.status_code == 422 and Task.objects.count() == 0
    # ...and refuses an employee from another company
    resp = _confirm(
        client, out["draft_batch_id"], [{"index": 2, "title": "x", "assignee_ids": [other_co.id]}]
    )
    assert resp.status_code == 422 and Task.objects.count() == 0


def test_missing_deadline_is_a_labelled_suggestion(team, monkeypatch):
    admin, rafi, _ = team
    client = signed_in(admin)
    task = {**RAFI_NABILA[0], "deadline_text": None, "priority": "medium"}
    out = _ask(client, monkeypatch, [task])
    draft = out["drafts"][0]
    assert draft["deadline_source"] == "suggested"
    assert dt.datetime.fromisoformat(draft["due_at"]) > dt.datetime.now(DHAKA)


def test_past_stated_deadline_is_flagged_not_trusted(team, monkeypatch):
    admin, *_ = team
    task = {**RAFI_NABILA[0], "deadline_text": None, "due_local": "2020-01-01T10:00"}
    out = _ask(signed_in(admin), monkeypatch, [task])
    draft = out["drafts"][0]
    assert draft["deadline_note"] and draft["deadline_source"] == "suggested"


def test_employee_cannot_use_admin_approval(team, monkeypatch):
    admin, rafi, nabila = team
    out = _ask(signed_in(admin), monkeypatch, RAFI_NABILA)
    # someone else's batch: not found, nothing created
    resp = _confirm(
        signed_in(rafi.user),
        out["draft_batch_id"],
        [{"index": 0, "title": "x", "assignee_ids": [rafi.id]}],
    )
    assert resp.status_code == 404 and Task.objects.count() == 0
    # an employee's own batch cannot assign to a colleague
    own = IrisTaskDraft.objects.create(
        company=rafi.company,
        user=rafi.user,
        payload=[{"index": 0, "improved_title": "x", "status": "open", "assignees": []}],
        expires_at=dt.datetime.now(DHAKA) + dt.timedelta(hours=1),
    )
    resp = _confirm(
        signed_in(rafi.user), own.id, [{"index": 0, "title": "x", "assignee_ids": [nabila.id]}]
    )
    assert resp.status_code == 403 and Task.objects.count() == 0


def test_discarded_draft_cannot_be_approved_and_approved_cannot_be_discarded(team, monkeypatch):
    admin, rafi, _ = team
    client = signed_in(admin)
    out = _ask(client, monkeypatch, RAFI_NABILA)
    batch = out["draft_batch_id"]
    call(client, "POST", f"/api/v1/iris/task-drafts/{batch}/discard", {"index": 1})
    assert (
        _confirm(client, batch, [{"index": 1, "title": "x", "assignee_ids": [rafi.id]}]).status_code
        == 409
    )
    _confirm(client, batch, [{"index": 0, "title": "ok", "assignee_ids": [rafi.id]}])
    assert (
        call(client, "POST", f"/api/v1/iris/task-drafts/{batch}/discard", {"index": 0}).status_code
        == 409
    )
    assert Task.objects.count() == 1
    assert IrisTaskDraft.objects.get(id=batch).status == IrisTaskDraft.Status.CONFIRMED


def test_overlong_title_is_a_400_not_a_500(team, monkeypatch):
    admin, rafi, _ = team
    client = signed_in(admin)
    out = _ask(client, monkeypatch, RAFI_NABILA[:1])
    resp = _confirm(
        client, out["draft_batch_id"], [{"index": 0, "title": "t" * 151, "assignee_ids": [rafi.id]}]
    )
    assert resp.status_code == 422 and Task.objects.count() == 0


def test_start_working_keeps_the_approved_deadline(team, monkeypatch):
    admin, rafi, _ = team
    client = signed_in(admin)
    out = _ask(client, monkeypatch, RAFI_NABILA[:1])
    _confirm(client, out["draft_batch_id"], [{"index": 0, "title": "t", "assignee_ids": [rafi.id]}])
    task = Task.objects.get()
    approved = task.due_at
    resp = call(signed_in(rafi.user), "POST", f"/api/v1/tasks/{task.public_id}/start")
    assert resp.status_code == 200
    task.refresh_from_db()
    assert task.status == "in_progress" and task.due_at == approved


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("tomorrow by 3 PM", dt.datetime(2026, 12, 3, 15, 0, tzinfo=DHAKA)),
        ("tomorrow", dt.datetime(2026, 12, 3, 18, 0, tzinfo=DHAKA)),
        ("today 5pm", dt.datetime(2026, 12, 2, 17, 0, tzinfo=DHAKA)),
        ("in 2 hours", dt.datetime(2026, 12, 2, 13, 0, tzinfo=DHAKA)),
        ("next Monday 10:30", dt.datetime(2026, 12, 7, 10, 30, tzinfo=DHAKA)),
        ("Thursday", dt.datetime(2026, 12, 3, 18, 0, tzinfo=DHAKA)),
        ("আগামীকাল বিকাল ৩টা", dt.datetime(2026, 12, 3, 15, 0, tzinfo=DHAKA)),
        ("tomorrow এর মধ্যে 4:30 pm", dt.datetime(2026, 12, 3, 16, 30, tzinfo=DHAKA)),
        (
            "next week",
            dt.datetime(2026, 12, 12, 18, 0, tzinfo=DHAKA),
        ),
        ("asap", None),
        (None, None),
    ],
)
def test_resolve_deadline(text, expected):
    got = resolve_deadline(text, NOW, is_working_day=lambda d: d.weekday() != 4)
    assert got == expected
