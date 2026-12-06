"""Istiak AI tools and the think-act-answer loop: role scoping, tenant isolation, safe errors."""

import datetime as dt
import json

import pytest
from django.utils import timezone

from ai.client import AIUnavailable
from assistant import services, tools
from attendance.models import AttendanceRecord, LeaveRequest
from attendance.policy import business_today, business_tz
from core.tenancy import tenant_context
from people.models import Employee
from tasks.models import Task
from tests.conftest import make_employee, make_user, post, signed_in
from tests.test_assistant import CHAT, stream_events

pytestmark = pytest.mark.django_db

DAY = dt.date(2026, 11, 20)  # a Friday


@pytest.fixture(autouse=True)
def tenant(company_a):
    with tenant_context(company_a.company_id):
        yield


def _at(day, hour):
    return dt.datetime.combine(day, dt.time(hour), tzinfo=business_tz())


@pytest.fixture
def office(company_a, company_b):
    """Four people in company A on DAY: on time, late, absent, on leave; one in company B."""
    people = [make_employee(company_a, f"IA-010{n}", f"tool.person{n}") for n in range(4)]
    Employee.all_companies.filter(pk__in=[p.pk for p in people]).update(weekly_off=[])
    for person in people:
        person.refresh_from_db()
    AttendanceRecord.all_companies.create(
        company=company_a,
        employee=people[0],
        work_date=DAY,
        status="on_time",
        check_in_at=_at(DAY, 9),
        check_out_at=_at(DAY, 19),
    )
    AttendanceRecord.all_companies.create(
        company=company_a,
        employee=people[1],
        work_date=DAY,
        status="late",
        check_in_at=_at(DAY, 11),
        check_out_at=_at(DAY, 19),
    )
    AttendanceRecord.all_companies.create(
        company=company_a, employee=people[2], work_date=DAY, status="absent"
    )
    LeaveRequest.all_companies.create(
        company=company_a,
        employee=people[3],
        public_id="lv-tool",
        from_date=DAY,
        to_date=DAY,
        reason="Private medical reason",
        status="approved",
        requested_at=timezone.now(),
    )
    Task.all_companies.create(
        company=company_a,
        employee=people[1],
        created_by=people[1].user,
        public_id="task-tool",
        title="Launch campaign",
        status="pending",
        due_date=business_today() - dt.timedelta(days=2),
        original_due=business_today() - dt.timedelta(days=2),
    )
    foreign = make_employee(company_b, "IA-0999", "tool.foreign")
    AttendanceRecord.all_companies.create(
        company=company_b, employee=foreign, work_date=DAY, status="absent"
    )
    return people, foreign


def test_attendance_on_date_names_each_status_within_the_company(company_a, office):
    people, foreign = office
    admin = make_user(company_a, "tool.admin", role="admin")

    result = tools.run_tool(admin, "attendance_on_date", {"date": DAY.isoformat()})

    assert result["weekday"] == "Friday"
    assert result["counts"] == {"on_time": 1, "late": 1, "absent": 1, "leave": 1}
    by_name = {row["name"]: row for row in result["people"]}
    assert by_name[people[1].user.full_name]["status"] == "late"
    assert by_name[people[1].user.full_name]["checkIn"] == "11:00"
    assert by_name[people[3].user.full_name]["status"] == "leave"
    assert foreign.user.full_name not in json.dumps(result)


def test_admin_tools_never_return_individual_salaries_or_leave_reasons(company_a, office):
    admin = make_user(company_a, "tool.admin.money", role="admin")
    everything = json.dumps(
        [
            tools.run_tool(admin, "payroll_overview", {}),
            tools.run_tool(admin, "find_employee", {"query": "Dept X"}),
            tools.run_tool(admin, "leave_requests", {"from_date": DAY.isoformat()}),
        ]
    )
    assert "120000" in everything  # 4 x 30000 company total
    assert '"30000' not in everything and '"baseSalary"' not in everything
    assert "Private medical reason" not in everything


def test_tasks_tool_flags_overdue_work(company_a, office):
    admin = make_user(company_a, "tool.admin.tasks", role="admin")
    result = tools.run_tool(admin, "tasks", {"overdue_only": True})
    assert result["total"] == 1
    assert result["tasks"][0]["title"] == "Launch campaign"
    assert result["tasks"][0]["overdue"] is True


def test_employee_only_gets_own_tools_and_own_data(company_a, office):
    people, _ = office
    me = people[1].user

    names = {spec["function"]["name"] for spec in tools.tool_specs(me)}
    assert names == {"my_attendance", "my_tasks", "my_meetings", "my_leave_requests"}
    assert "error" in tools.run_tool(me, "attendance_on_date", {"date": DAY.isoformat()})

    mine = tools.run_tool(
        me, "my_attendance", {"from_date": DAY.isoformat(), "to_date": DAY.isoformat()}
    )
    assert mine["days"] == [
        {
            "date": DAY.isoformat(),
            "weekday": "Fri",
            "status": "late",
            "checkIn": "11:00",
            "checkOut": "19:00",
        }
    ]
    text = json.dumps(mine)
    for other in (people[0], people[2], people[3]):
        assert other.user.full_name not in text


@pytest.mark.parametrize(
    "args, message",
    [
        ({"date": "last friday"}, "date must be a date"),
        ({"from_date": "2026-01-01", "to_date": "2026-11-20"}, "at most 62 days"),
        ({"from_date": "2026-11-21", "to_date": "2026-11-20"}, "on or before"),
    ],
)
def test_bad_arguments_become_short_errors(company_a, office, args, message):
    admin = make_user(company_a, "tool.admin.bad", role="admin")
    name = "attendance_on_date" if "date" in args else "attendance_summary"
    assert message in tools.run_tool(admin, name, args)["error"]


def test_calendar_names_weekdays_so_the_model_does_not_count():
    text = services.calendar_text(dt.date(2026, 11, 21))
    assert "2026-11-21 Saturday (today)" in text
    assert "2026-11-20 Friday (yesterday)" in text
    assert "2026-11-13 Friday" in text


class ToolThenAnswerClient:
    """First turn asks for a tool; the next turn answers from the tool result."""

    def __init__(self, call):
        self.call = call
        self.turns = []

    def stream_chat(self, messages, tools=None):
        self.turns.append({"messages": list(messages), "tools": tools})
        if len(self.turns) == 1:
            yield ("content", "Let me check. ")
            yield ("tool_calls", [self.call])
            return
        yield ("content", "One person was absent.")


def test_chat_calls_a_tool_shows_progress_and_answers(company_a, office, monkeypatch):
    people, _ = office
    client = ToolThenAnswerClient(
        {"id": "c1", "name": "attendance_on_date", "arguments": json.dumps({"date": "2026-11-20"})}
    )
    monkeypatch.setattr(services, "get_client", lambda: client)
    # The calendar lists the last 14 days: pin "today" so DAY stays inside it on any run date.
    monkeypatch.setattr(services, "business_today", lambda: DAY + dt.timedelta(days=1))
    admin = make_user(company_a, "tool.chat.admin", role="admin")

    events = stream_events(post(signed_in(admin), CHAT, {"message": "Who was absent last Friday?"}))

    statuses = [event["status"] for event in events if "status" in event]
    assert statuses == ["Thinking…", "Checking attendance for 2026-11-20…"]
    assert "".join(event["delta"] for event in events if "delta" in event) == (
        "One person was absent."
    )
    assert events[-1]["text"] == "One person was absent."  # the held plan text is dropped
    second = client.turns[1]["messages"]
    assert second[-2]["tool_calls"][0]["function"]["name"] == "attendance_on_date"
    assert second[-1]["role"] == "tool"
    assert people[2].user.full_name in second[-1]["content"]
    assert "2026-11-20 Friday" in second[0]["content"]


def test_employee_cannot_reach_admin_data_through_a_requested_tool(company_a, office, monkeypatch):
    people, _ = office
    client = ToolThenAnswerClient(
        {"id": "c1", "name": "attendance_on_date", "arguments": '{"date": "2026-11-20"}'}
    )
    monkeypatch.setattr(services, "get_client", lambda: client)

    stream_events(post(signed_in(people[1].user), CHAT, {"message": "Who was absent?"}))

    tool_result = client.turns[1]["messages"][-1]["content"]
    assert "not available" in tool_result
    assert people[2].user.full_name not in tool_result
    offered = {spec["function"]["name"] for spec in client.turns[0]["tools"]}
    assert "attendance_on_date" not in offered


def test_tool_rounds_are_capped_and_the_last_turn_must_answer(company_a, monkeypatch):
    class LoopingClient:
        def __init__(self):
            self.tools_offered = []

        def stream_chat(self, messages, tools=None):
            self.tools_offered.append(tools is not None)
            if tools is None:
                yield ("content", "Here is what I found.")
                return
            yield ("tool_calls", [{"id": "", "name": "payroll_overview", "arguments": ""}])

    client = LoopingClient()
    monkeypatch.setattr(services, "get_client", lambda: client)
    admin = make_user(company_a, "tool.loop.admin", role="admin")

    events = stream_events(post(signed_in(admin), CHAT, {"message": "Totals?"}))

    assert client.tools_offered == [True] * services.MAX_TOOL_ROUNDS + [False]
    assert events[-1]["text"] == "Here is what I found."


def test_ai_failure_mid_loop_still_degrades_to_offline_message(company_a, monkeypatch):
    class Broken:
        def stream_chat(self, messages, tools=None):
            raise AIUnavailable("down", "unreachable")
            yield  # pragma: no cover

    monkeypatch.setattr(services, "get_client", lambda: Broken())
    admin = make_user(company_a, "tool.down.admin", role="admin")
    events = stream_events(post(signed_in(admin), CHAT, {"message": "Hi"}))
    assert events[-1]["text"] == services.OFFLINE_MESSAGE


def test_payroll_hides_one_person_department_totals(company_a, office):
    from people.models import Department

    people, _ = office
    solo = Department.all_companies.create(
        company=company_a, public_id="dept-solo", name="Solo", normalized_name="solo"
    )
    Employee.all_companies.filter(pk=people[0].pk).update(department=solo, base_salary=55555)
    admin = make_user(company_a, "tool.admin.solo", role="admin")

    result = tools.run_tool(admin, "payroll_overview", {})

    assert result["baseSalaryByDepartment"]["Solo"].startswith("hidden")
    assert "55555" not in json.dumps(result["baseSalaryByDepartment"])
