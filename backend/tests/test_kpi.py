"""B6: KPI rules, approve list, manual points, leaderboards and the applied ledger."""

import datetime as dt
import io
import json

import pytest
from django.core.management import call_command

from accounts.models import User
from attendance.models import OvertimeEntry
from core.models import AuditEvent, Company
from core.tenancy import tenant_context
from kpi import services
from kpi.models import AutomaticEvent, KpiCandidate, KpiRule, KpiRuleVersion, PointEntry
from people.models import Employee
from tests.conftest import csrf_client, csrf_headers, make_employee, make_user, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

RULE = {
    "id": "",
    "name": "Early delivery",
    "event": "task_completed",
    "condition": "hours_early",
    "threshold": 2,
    "direction": "reward",
    "points": 2,
    "departmentIds": [],
    "maxPerDay": 3,
    "enabled": True,
}


@pytest.fixture(autouse=True)
def demo(settings):
    settings.DEBUG = True
    call_command("seed_demo", stdout=io.StringIO())
    settings.DEBUG = False


@pytest.fixture
def sadia():
    return signed_in(User.objects.get(username="sadia.karim"))


@pytest.fixture
def rahim():
    return signed_in(User.objects.get(username="rahim.uddin"))


@pytest.fixture
def other():
    company = Company.objects.create(name="Other Co", slug="other-co")
    admin = make_user(company, "other.admin", role="admin")
    emp = make_employee(company, "IA-5001", "outsider.one")
    with tenant_context(company):
        PointEntry.objects.create(
            public_id="pt-foreign",
            employee=emp,
            entry_date=dt.date(2026, 11, 3),
            points=50,
            reason="Foreign",
            source_kind="manual",
            created_by=admin,
        )
    return company, admin, emp


def send(client, method, url, data=None, **headers):
    client.get("/api/v1/auth/csrf")
    return client.generic(
        method,
        url,
        json.dumps(data if data is not None else {}),
        content_type="application/json",
        **csrf_headers(client),
        **headers,
    )


def manual(client, key="k-1", **overrides):
    body = {
        "employeeId": "IA-1024",
        "direction": "reward",
        "points": 3,
        "reason": "Great client call",
        "notify": False,
    }
    body.update(overrides)
    return send(client, "POST", "/api/v1/admin/points/manual", body, HTTP_IDEMPOTENCY_KEY=key)


def demo_company():
    return Company.objects.get(slug="istiak-ads-demo")


def total(client, url="/api/v1/me/points"):
    return sum(p["points"] for p in client.get(url).json())


# --- access 401 / 403 / 404 ---

ADMIN_CALLS = [
    ("GET", "/api/v1/admin/kpi/rules"),
    ("POST", "/api/v1/admin/kpi/rules"),
    ("PUT", "/api/v1/admin/kpi/rules/R1"),
    ("DELETE", "/api/v1/admin/kpi/rules/R1"),
    ("GET", "/api/v1/admin/kpi/candidates"),
    ("POST", "/api/v1/admin/kpi/candidates/demo-kpi-positive/decision"),
    ("POST", "/api/v1/admin/points/manual"),
]
EMPLOYEE_CALLS = [("GET", "/api/v1/me/kpi/candidates"), ("GET", "/api/v1/me/points")]
SHARED_CALLS = [("GET", "/api/v1/leaderboards/kpi"), ("GET", "/api/v1/employees/IA-1024/points")]


@pytest.mark.parametrize("method,url", ADMIN_CALLS + EMPLOYEE_CALLS + SHARED_CALLS)
def test_signed_out_is_401(method, url):
    assert_error(send(csrf_client(), method, url), 401, "unauthenticated")


@pytest.mark.parametrize("method,url", ADMIN_CALLS)
def test_employee_on_admin_route_is_403(rahim, method, url):
    assert_error(send(rahim, method, url), 403, "forbidden")


@pytest.mark.parametrize("method,url", EMPLOYEE_CALLS)
def test_admin_on_employee_route_is_403(sadia, method, url):
    assert_error(send(sadia, method, url), 403, "forbidden")


def test_employee_reads_only_own_points(rahim):
    assert rahim.get("/api/v1/employees/IA-1024/points").status_code == 200
    assert_error(rahim.get("/api/v1/employees/IA-1001/points"), 404, "not_found")


def test_unknown_rows_are_404(sadia):
    assert_error(send(sadia, "PUT", "/api/v1/admin/kpi/rules/nope", RULE), 404, "not_found")
    assert_error(send(sadia, "DELETE", "/api/v1/admin/kpi/rules/nope"), 404, "not_found")
    url = "/api/v1/admin/kpi/candidates/nope/decision"
    assert_error(send(sadia, "POST", url, {"status": "approved"}), 404, "not_found")


def test_points_have_no_edit_route(sadia):
    for method in ("PUT", "PATCH", "DELETE"):
        assert send(sadia, method, "/api/v1/admin/points/manual").status_code == 405


# --- two companies ---


def test_other_company_rows_are_invisible(sadia, other):
    _company, admin, emp = other
    assert_error(sadia.get("/api/v1/employees/IA-5001/points"), 404, "not_found")
    board = sadia.get("/api/v1/leaderboards/kpi?period=all").json()
    assert "IA-5001" not in {r["employee"]["id"] for r in board}
    outsider = signed_in(admin)
    assert outsider.get("/api/v1/admin/kpi/candidates").json() == []
    assert outsider.get("/api/v1/admin/kpi/rules").json() == []
    url = "/api/v1/admin/kpi/candidates/demo-kpi-positive/decision"
    assert_error(send(outsider, "POST", url, {"status": "approved"}), 404, "not_found")
    assert_error(manual(outsider), 422, "validation")  # IA-1024 is not their employee
    foreign = outsider.get("/api/v1/leaderboards/kpi?period=all").json()
    assert [(r["employee"]["id"], r["value"]) for r in foreign] == [("IA-5001", 50)]


# --- seed matches the mock ---


def test_seed_matches_mock(sadia, rahim):
    rules = sadia.get("/api/v1/admin/kpi/rules").json()
    assert [r["id"] for r in rules] == [f"R{i}" for i in range(1, 10)]
    r8 = next(r for r in rules if r["id"] == "R8")
    assert r8["departmentIds"] == ["video-editing", "web-development"] and r8["maxPerDay"] == 3
    assert total(rahim) == 53  # November net 13 + B7 approved salary-history net 40
    assert total(rahim, "/api/v1/me/points?month=2026-11") == 13
    pending = sadia.get("/api/v1/admin/kpi/candidates?status=pending").json()
    assert {c["id"] for c in pending} == {"demo-kpi-positive", "demo-kpi-negative"}
    board = sadia.get("/api/v1/leaderboards/kpi?period=all").json()
    values = {r["employee"]["id"]: r["value"] for r in board}
    assert values["IA-1001"] == 24 and values["IA-1019"] == -2 and values["IA-1016"] == 7
    assert board[0]["rank"] == 1 and board[0]["employee"]["id"] == "IA-1024"
    assert set(board[0]["employee"]) == {"id", "fullName", "departmentId", "avatarTone"}


# --- unapproved points never count ---


def test_pending_and_rejected_candidates_never_count(sadia, rahim):
    before = total(rahim)
    board = {
        r["employee"]["id"]: r["value"]
        for r in rahim.get("/api/v1/leaderboards/kpi?period=all").json()
    }
    assert board["IA-1024"] == before == 53
    url = "/api/v1/admin/kpi/candidates/demo-kpi-negative/decision"
    assert_error(send(sadia, "POST", url, {"status": "rejected"}), 422, "validation")
    rejected = send(sadia, "POST", url, {"status": "rejected", "reason": "Traffic jam"})
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert total(rahim) == 53
    mine = {
        c["id"]: c["status"] for c in rahim.get("/api/v1/me/kpi/candidates?month=2026-11").json()
    }
    assert mine["demo-kpi-negative"] == "rejected" and mine["demo-kpi-positive"] == "pending"


def test_approval_applies_once_and_retry_is_safe(sadia, rahim):
    url = "/api/v1/admin/kpi/candidates/demo-kpi-positive/decision"
    first = send(sadia, "POST", url, {"status": "approved"})
    assert first.status_code == 200 and first.json()["appliedEntryId"]
    again = send(sadia, "POST", url, {"status": "approved"})
    assert again.status_code == 200 and again.json() == first.json()
    assert_error(send(sadia, "POST", url, {"status": "rejected", "reason": "x"}), 409, "conflict")
    with tenant_context(demo_company()):
        assert PointEntry.objects.filter(candidate__public_id="demo-kpi-positive").count() == 1
    assert total(rahim) == 55
    assert AuditEvent.all_companies.filter(action="kpi.candidate_approved").count() == 1


def test_approved_overtime_waits_as_candidate(sadia):
    # OT-1: IA-1002 (Video Editing, R8 applies), 90 minutes -> 1 proposed point.
    before = total(sadia, "/api/v1/employees/IA-1002/points")
    body = {"ids": ["OT-1"], "status": "approved"}
    assert send(sadia, "POST", "/api/v1/admin/overtime/decision", body).status_code == 200
    pending = sadia.get("/api/v1/admin/kpi/candidates?status=pending&employeeId=IA-1002").json()
    candidate = next(c for c in pending if c["eventId"] == "overtime:OT-1")
    assert candidate["proposedPoints"] == 1 and candidate["ruleId"] == "R8"
    assert total(sadia, "/api/v1/employees/IA-1002/points") == before  # not yet
    url = f"/api/v1/admin/kpi/candidates/{candidate['id']}/decision"
    assert send(sadia, "POST", url, {"status": "approved"}).status_code == 200
    assert total(sadia, "/api/v1/employees/IA-1002/points") == before + 1
    ot = next(o for o in sadia.get("/api/v1/admin/overtime").json() if o["id"] == "OT-1")
    assert ot["kpiStatus"] == "approved" and ot["awarded"] == 1


def test_candidate_filters_validate(sadia):
    assert_error(sadia.get("/api/v1/admin/kpi/candidates?month=2026-13"), 422, "validation")
    assert_error(sadia.get("/api/v1/admin/kpi/candidates?status=maybe"), 422, "validation")
    rows = sadia.get("/api/v1/admin/kpi/candidates?month=2026-10").json()
    assert rows and all(c["eventDate"].startswith("2026-10") for c in rows)


# --- rules ---


def test_rule_create_edit_archive_keeps_history(sadia):
    created = send(sadia, "POST", "/api/v1/admin/kpi/rules", RULE)
    assert created.status_code == 201
    rule = next(r for r in created.json()["rules"] if r["name"] == "Early delivery")
    assert rule["version"] == 1 and rule["id"].startswith("rule-")
    edited = send(
        sadia, "PUT", f"/api/v1/admin/kpi/rules/{rule['id']}", {**RULE, "points": 5}
    ).json()
    rule = next(r for r in edited["rules"] if r["id"] == rule["id"])
    assert rule["version"] == 2 and rule["points"] == 5
    deleted = send(sadia, "DELETE", f"/api/v1/admin/kpi/rules/{rule['id']}").json()
    assert rule["id"] not in {r["id"] for r in deleted["rules"]}
    with tenant_context(demo_company()):
        assert KpiRuleVersion.objects.filter(rule__public_id=rule["id"]).count() == 2
        assert KpiRule.objects.get(public_id=rule["id"]).archived_at is not None
    actions = set(AuditEvent.all_companies.values_list("action", flat=True))
    assert {"kpi.rule_created", "kpi.rule_updated", "kpi.rule_archived"} <= actions


@pytest.mark.parametrize(
    "change",
    [
        {"condition": "late_minutes"},  # wrong event pairing
        {"points": 0},
        {"points": 101},
        {"maxPerDay": 1.5},
        {"threshold": 10001},
        {"name": " "},
        {"departmentIds": ["no-such-dept"]},
        {"direction": "both"},
        {"extra": 1},
    ],
)
def test_rule_validation(sadia, change):
    assert_error(
        send(sadia, "POST", "/api/v1/admin/kpi/rules", {**RULE, **change}), 422, "validation"
    )


def test_evaluator_snapshots_once_caps_and_ignores_later_edits():
    company = demo_company()
    with tenant_context(company):
        emp = Employee.objects.get(employee_code="IA-1002")  # Video Editing
        day = dt.date(2026, 11, 12)
        args = {"employee": emp, "date": day, "event": "overtime_approved"}
        made = services.evaluate_event(key="ev-1", condition="approved_hours", value=2, **args)
        assert [c.proposed_points for c in made] == [2]
        # Same day: R8 maxPerDay 3 leaves 1 point; a replayed key does nothing.
        made = services.evaluate_event(key="ev-2", condition="approved_hours", value=3, **args)
        assert [c.proposed_points for c in made] == [1]
        assert (
            services.evaluate_event(key="ev-1", condition="approved_hours", value=3, **args) == []
        )
        # Unmatched events are still recorded, so later rule edits cannot re-evaluate them.
        late = {"employee": emp, "date": day, "event": "check_in", "condition": "late_minutes"}
        assert services.evaluate_event(key="late-1", value=10, **late) == []  # strict >
        assert AutomaticEvent.objects.filter(public_id="late-1").exists()
        KpiRule.objects.filter(public_id="R1").update(threshold=5)
        assert services.evaluate_event(key="late-1", value=10, **late) == []
        assert not PointEntry.objects.filter(entry_date=day).exists()  # evaluator applies none
        assert KpiCandidate.objects.filter(event_date=day, status="pending").count() == 2


# --- manual points and corrections ---


def test_manual_points_need_key_reason_and_are_idempotent(sadia, rahim):
    no_key = send(sadia, "POST", "/api/v1/admin/points/manual", {"employeeId": "IA-1024"})
    assert_error(no_key, 422, "validation")
    assert_error(manual(sadia, reason="  "), 422, "validation")
    assert_error(manual(sadia, points=0), 422, "validation")
    assert manual(sadia).status_code == 201
    assert manual(sadia).status_code == 201  # exact retry
    assert total(rahim) == 56
    assert_error(manual(sadia, points=4), 409, "conflict")
    assert AuditEvent.all_companies.filter(action="points.manual").count() == 1


def test_corrections_are_linked_and_bounded(sadia, rahim):
    data = manual(sadia, key="orig", points=3).json()
    original = next(p for p in data["points"] if p["reason"] == "Great client call")
    fix = {"direction": "deduct", "adjustsEntryId": original["id"]}
    assert manual(sadia, key="c1", points=2, **fix).status_code == 201
    assert_error(manual(sadia, key="c2", points=2, **fix), 422, "validation")  # 2 + 2 > 3
    same_sign = {"direction": "reward", "adjustsEntryId": original["id"]}
    assert_error(manual(sadia, key="c3", points=1, **same_sign), 422, "validation")
    other_emp = {**fix, "employeeId": "IA-1001"}
    assert_error(manual(sadia, key="c4", points=1, **other_emp), 422, "validation")
    assert manual(sadia, key="c5", points=1, **fix).status_code == 201
    assert total(rahim) == 53  # +3 - 2 - 1; B7 includes approved history
    linked = [p for p in rahim.get("/api/v1/me/points").json() if p.get("adjustsEntryId")]
    assert sorted(p["points"] for p in linked) == [-2, -1]
    assert AuditEvent.all_companies.filter(action="points.correction").count() == 2


def test_manual_notify_reaches_employee(sadia, rahim):
    from notifications.models import NotificationReceipt

    manual(sadia, key="n-1", notify=True)
    receipts = NotificationReceipt.all_companies.filter(user__username="rahim.uddin")
    assert receipts.filter(notification__title="Points updated").count() == 1


# --- leaderboards ---


def test_leaderboard_periods(rahim):
    assert_error(rahim.get("/api/v1/leaderboards/kpi?period=yearly"), 422, "validation")
    for period in ("weekly", "monthly", "all"):
        rows = rahim.get(f"/api/v1/leaderboards/kpi?period={period}").json()
        ranks = [r["rank"] for r in rows]
        assert ranks == sorted(ranks) and ranks[0] == 1


def test_leaderboard_ties_share_rank():
    with tenant_context(demo_company()):
        rows = services.kpi_leaderboard("weekly", today=dt.date(2026, 1, 5))
    assert {r["rank"] for r in rows} == {1} and all(r["value"] == 0 for r in rows)


# --- Settings -> Notifications toggles (B17-2) ---


def _toggle(kind, on):
    from core.models import CompanySettings

    with tenant_context(demo_company()):
        CompanySettings.objects.update(**{f"notify_{kind}": on})


def test_points_notification_follows_settings_toggle(sadia, rahim):
    from notifications.models import NotificationReceipt

    _toggle("points", False)
    manual(sadia, key="off-1", notify=True)
    receipts = NotificationReceipt.all_companies.filter(user__username="rahim.uddin")
    assert not receipts.filter(notification__title="Points updated").exists()
    _toggle("points", True)
    manual(sadia, key="on-1", notify=True)
    assert receipts.filter(notification__title="Points updated").count() == 1


def test_overtime_decision_notifies_unless_turned_off(sadia):
    from notifications.models import Notification

    _toggle("overtime", False)
    body = {"ids": ["OT-1"], "status": "approved"}
    assert send(sadia, "POST", "/api/v1/admin/overtime/decision", body).status_code == 200
    with tenant_context(demo_company()):
        assert not Notification.objects.filter(event_key__startswith="overtime:").exists()
        pending = OvertimeEntry.objects.filter(status="pending").values_list("public_id", flat=True)
        other = next(iter(pending))
    _toggle("overtime", True)
    body = {"ids": [other], "status": "rejected"}
    assert send(sadia, "POST", "/api/v1/admin/overtime/decision", body).status_code == 200
    with tenant_context(demo_company()):
        notice = Notification.objects.get(event_key=f"overtime:{other}:rejected")
        assert notice.title == "Overtime not approved" and notice.audience == "employee"
