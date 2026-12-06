"""B13: exhaustive URL sweep over every pattern in config/urls.py.

The inventory is explicit: adding, removing or changing a route's methods fails
`test_url_inventory_is_current` until this file is updated.
"""

import datetime as dt
import json
from dataclasses import dataclass

import pytest
from django.utils import timezone

from accounts.models import AuthChallenge
from assistant.models import Attachment, Conversation
from attendance.models import BreakEntry, LeaveRequest, Meeting, SyncRun
from complaints.models import Complaint
from config.urls import urlpatterns
from kpi.models import AutomaticEvent, KpiCandidate, KpiRule
from notifications.models import Notification, NotificationReceipt
from payroll.models import SalaryChange
from people.models import Department, Employee, JobRole
from reports.models import DailyReport, PeriodReport
from tasks.models import IrisTaskDraft, Task
from tests.conftest import csrf_client, csrf_headers, make_user, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db

HTTP_METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")


@dataclass(frozen=True)
class RouteSpec:
    methods: tuple[str, ...]
    example: str
    public_status: int | None = None


def route(methods: str, example: str, public_status: int | None = None) -> RouteSpec:
    return RouteSpec(tuple(methods.split("|")), example, public_status)


# Every str(p.pattern) from config.urls.urlpatterns, in declaration order.
ROUTES: dict[str, RouteSpec] = {
    "api/v1/me/productivity": route("GET", "/api/v1/me/productivity"),
    "api/v1/admin/employees/<str:employee_id>/productivity": route(
        "GET", "/api/v1/admin/employees/IA-0000/productivity"
    ),
    "api/v1/leaderboards/productivity": route("GET", "/api/v1/leaderboards/productivity"),
    "api/v1/admin/ai/health": route("GET", "/api/v1/admin/ai/health"),
    "api/v1/me/reports/daily/<str:date>/draft": route(
        "GET", "/api/v1/me/reports/daily/2026-11-16/draft"
    ),
    "api/v1/me/reports/daily": route("PUT", "/api/v1/me/reports/daily"),
    "api/v1/me/reports/daily/<str:report_id>/submit": route(
        "POST", "/api/v1/me/reports/daily/missing/submit"
    ),
    "api/v1/me/reports/periods/generate": route("POST", "/api/v1/me/reports/periods/generate"),
    "api/v1/me/reports/periods/<str:report_id>": route("PUT", "/api/v1/me/reports/periods/missing"),
    "api/v1/me/reports/periods/<str:report_id>/submit": route(
        "POST", "/api/v1/me/reports/periods/missing/submit"
    ),
    "api/v1/me/reports": route("GET", "/api/v1/me/reports"),
    "api/v1/admin/reports": route("GET", "/api/v1/admin/reports"),
    "api/v1/reports/<str:report_id>": route("GET", "/api/v1/reports/missing"),
    "api/v1/me/meetings": route("GET|POST", "/api/v1/me/meetings"),
    "api/v1/me/meetings/<str:meeting_id>": route("PATCH", "/api/v1/me/meetings/missing"),
    "api/v1/admin/meetings": route("GET|POST|PUT|PATCH|DELETE", "/api/v1/admin/meetings"),
    "api/v1/accounts/mentions": route("GET", "/api/v1/accounts/mentions"),
    "api/v1/complaints": route("GET", "/api/v1/complaints"),
    "api/v1/complaints/<str:complaint_id>": route("GET", "/api/v1/complaints/missing"),
    "api/v1/admin/dashboard": route("GET", "/api/v1/admin/dashboard"),
    "api/v1/admin": route("GET", "/api/v1/admin"),
    "api/v1/admin/work": route("GET", "/api/v1/admin/work"),
    "api/v1/admin/shell/status": route("GET", "/api/v1/admin/shell/status"),
    "api/v1/admin/settings/company": route("GET", "/api/v1/admin/settings/company"),
    "api/v1/admin/settings": route("GET|PUT", "/api/v1/admin/settings"),
    "api/v1/admin/integrations/stellar": route("PUT", "/api/v1/admin/integrations/stellar"),
    "api/v1/admin/settings/logo": route("POST|DELETE", "/api/v1/admin/settings/logo"),
    "api/v1/company/branding": route("GET", "/api/v1/company/branding"),
    "api/v1/company/logo": route("GET", "/api/v1/company/logo"),
    "api/v1/me": route("GET", "/api/v1/me"),
    "api/v1/me/complaints": route("POST", "/api/v1/me/complaints"),
    "api/v1/me/complaint-draft": route("GET|PUT", "/api/v1/me/complaint-draft"),
    "api/v1/notifications": route("GET", "/api/v1/notifications"),
    "api/v1/notifications/unread-count": route("GET", "/api/v1/notifications/unread-count"),
    "api/v1/notifications/read-all": route("POST", "/api/v1/notifications/read-all"),
    "api/v1/notifications/<str:notice_id>/read": route(
        "POST", "/api/v1/notifications/missing/read"
    ),
    "api/v1/admin/complaints": route("GET", "/api/v1/admin/complaints"),
    "api/v1/admin/complaints/<str:complaint_id>/messages": route(
        "POST", "/api/v1/admin/complaints/missing/messages"
    ),
    "api/v1/admin/complaints/<str:complaint_id>/status": route(
        "PATCH", "/api/v1/admin/complaints/missing/status"
    ),
    "api/v1/me/breaks": route("GET", "/api/v1/me/breaks"),
    "api/v1/me/breaks/active": route("GET", "/api/v1/me/breaks/active"),
    "api/v1/me/breaks/start": route("POST", "/api/v1/me/breaks/start"),
    "api/v1/me/breaks/<str:break_id>/stop": route("POST", "/api/v1/me/breaks/missing/stop"),
    "api/v1/admin/breaks/active": route("GET", "/api/v1/admin/breaks/active"),
    "api/v1/admin/breaks": route("GET", "/api/v1/admin/breaks"),
    "api/v1/admin/breaks/<str:break_id>/end": route("POST", "/api/v1/admin/breaks/missing/end"),
    "api/v1/employees/<str:employee_id>/salary": route("GET", "/api/v1/employees/IA-0000/salary"),
    "api/v1/me/salary": route("GET", "/api/v1/me/salary"),
    "api/v1/me/salary/payslip": route("GET", "/api/v1/me/salary/payslip"),
    "api/v1/employees/<str:employee_id>/salary/payslip": route(
        "GET", "/api/v1/employees/IA-0000/salary/payslip"
    ),
    "api/v1/admin/employees/<str:employee_id>/increments": route(
        "POST", "/api/v1/admin/employees/IA-0000/increments"
    ),
    "api/v1/admin/employees/<str:employee_id>/salary-changes": route(
        "GET|POST", "/api/v1/admin/employees/IA-0000/salary-changes"
    ),
    "api/v1/admin/salary-changes/bulk": route("POST", "/api/v1/admin/salary-changes/bulk"),
    "api/v1/admin/salary-changes/<str:change_id>": route(
        "PUT|DELETE", "/api/v1/admin/salary-changes/missing"
    ),
    "api/v1/me/salary-history": route("GET", "/api/v1/me/salary-history"),
    "api/v1/admin/payroll/<str:month>/finalize": route(
        "POST", "/api/v1/admin/payroll/2026-10/finalize"
    ),
    "api/v1/health": route("GET", "/api/v1/health", 200),
    "api/v1/auth/csrf": route("GET", "/api/v1/auth/csrf", 200),
    "api/v1/auth/me": route("GET", "/api/v1/auth/me"),
    "api/v1/auth/login": route("POST", "/api/v1/auth/login", 422),
    "api/v1/auth/logout": route("POST", "/api/v1/auth/logout"),
    "api/v1/auth/password": route("POST", "/api/v1/auth/password"),
    "api/v1/auth/two-factor/setup": route("GET", "/api/v1/auth/two-factor/setup"),
    "api/v1/auth/two-factor/qr": route("GET", "/api/v1/auth/two-factor/qr"),
    "api/v1/auth/two-factor/confirm": route("POST", "/api/v1/auth/two-factor/confirm"),
    "api/v1/auth/backup-codes": route("GET", "/api/v1/auth/backup-codes"),
    "api/v1/auth/backup-codes/reissue": route("POST", "/api/v1/auth/backup-codes/reissue"),
    "api/v1/auth/onboarding/finish": route("POST", "/api/v1/auth/onboarding/finish"),
    "api/v1/auth/verify": route("POST", "/api/v1/auth/verify"),
    "api/v1/auth/reauthenticate": route("POST", "/api/v1/auth/reauthenticate"),
    "api/v1/auth/password-reset-requests": route(
        "POST", "/api/v1/auth/password-reset-requests", 422
    ),
    "api/v1/me/security/backup-codes/regenerate": route(
        "POST", "/api/v1/me/security/backup-codes/regenerate"
    ),
    "api/v1/me/security/authenticator/move": route(
        "POST", "/api/v1/me/security/authenticator/move"
    ),
    "api/v1/admin/employees/<str:employee_id>/temporary-password": route(
        "POST", "/api/v1/admin/employees/IA-0000/temporary-password"
    ),
    "api/v1/admin/employees/<str:employee_id>/two-factor/reset": route(
        "POST", "/api/v1/admin/employees/IA-0000/two-factor/reset"
    ),
    "api/v1/admin/departments": route("GET|POST", "/api/v1/admin/departments"),
    "api/v1/admin/departments/<str:public_id>": route(
        "PATCH", "/api/v1/admin/departments/dept-missing"
    ),
    "api/v1/admin/roles": route("GET|POST", "/api/v1/admin/roles"),
    "api/v1/admin/roles/<str:public_id>": route("PATCH", "/api/v1/admin/roles/role-missing"),
    "api/v1/admin/employees": route("GET|POST", "/api/v1/admin/employees"),
    "api/v1/admin/employees/username-available": route(
        "GET", "/api/v1/admin/employees/username-available"
    ),
    "api/v1/admin/employees/<str:employee_id>": route(
        "GET|PATCH", "/api/v1/admin/employees/IA-0000"
    ),
    "api/v1/me/password": route("POST", "/api/v1/me/password"),
    "api/v1/employees/<str:employee_id>/attendance": route(
        "GET", "/api/v1/employees/IA-0000/attendance"
    ),
    "api/v1/me/attendance": route("GET", "/api/v1/me/attendance"),
    "api/v1/admin/attendance": route("GET", "/api/v1/admin/attendance"),
    "api/v1/admin/attendance/sync": route("POST", "/api/v1/admin/attendance/sync"),
    "api/v1/admin/attendance/sync-status": route(
        "GET", "/api/v1/admin/attendance/sync-status?id=sync-missing"
    ),
    "api/v1/admin/attendance/<str:employee_id>/<str:work_date>": route(
        "PATCH", "/api/v1/admin/attendance/IA-0000/2026-11-23"
    ),
    "api/v1/admin/attendance/corrections": route("GET", "/api/v1/admin/attendance/corrections"),
    "api/v1/admin/attendance/corrections/<str:correction_id>/approve": route(
        "POST", "/api/v1/admin/attendance/corrections/missing/approve"
    ),
    "api/v1/admin/attendance/corrections/<str:correction_id>/reject": route(
        "POST", "/api/v1/admin/attendance/corrections/missing/reject"
    ),
    "api/v1/admin/fingerprint/employees": route("GET", "/api/v1/admin/fingerprint/employees"),
    "api/v1/admin/fingerprint/link": route("POST", "/api/v1/admin/fingerprint/link"),
    "api/v1/admin/fingerprint/add-to-machine": route(
        "POST", "/api/v1/admin/fingerprint/add-to-machine"
    ),
    "api/v1/admin/fingerprint/remove-from-machine": route(
        "POST", "/api/v1/admin/fingerprint/remove-from-machine"
    ),
    "api/v1/admin/fingerprint/unmatched": route("GET", "/api/v1/admin/fingerprint/unmatched"),
    "api/v1/admin/fingerprint/sync-now": route("POST", "/api/v1/admin/fingerprint/sync-now"),
    "api/v1/admin/fingerprint/status": route("GET", "/api/v1/admin/fingerprint/status"),
    "api/v1/admin/fingerprint/machine-users": route(
        "GET", "/api/v1/admin/fingerprint/machine-users"
    ),
    "api/v1/admin/fingerprint/today": route("GET", "/api/v1/admin/fingerprint/today"),
    "api/v1/admin/fingerprint/import-history": route(
        "POST", "/api/v1/admin/fingerprint/import-history"
    ),
    "api/v1/me/attendance/corrections": route("GET|POST", "/api/v1/me/attendance/corrections"),
    "api/v1/me/leave": route("GET|POST", "/api/v1/me/leave"),
    "api/v1/admin/leave": route("GET", "/api/v1/admin/leave"),
    "api/v1/admin/leave/<str:leave_id>/decision": route(
        "POST", "/api/v1/admin/leave/missing/decision"
    ),
    "api/v1/me/tasks": route("GET|POST", "/api/v1/me/tasks"),
    "api/v1/me/tasks/<str:task_id>": route("PATCH|DELETE", "/api/v1/me/tasks/missing"),
    "api/v1/me/tasks/<str:task_id>/date": route("PATCH", "/api/v1/me/tasks/missing/date"),
    "api/v1/me/tasks/<str:task_id>/status": route("PATCH", "/api/v1/me/tasks/missing/status"),
    "api/v1/admin/tasks": route("GET|POST|PUT|PATCH|DELETE", "/api/v1/admin/tasks"),
    "api/v1/admin/tasks/<str:task_id>": route(
        "GET|POST|PUT|PATCH|DELETE", "/api/v1/admin/tasks/missing"
    ),
    "api/v1/tasks/<str:task_id>/start": route("POST", "/api/v1/tasks/missing/start"),
    "api/tasks/<str:task_id>/start": route("POST", "/api/tasks/missing/start"),
    "api/v1/tasks/<str:task_id>/decline": route("POST", "/api/v1/tasks/missing/decline"),
    "api/tasks/<str:task_id>/decline": route("POST", "/api/tasks/missing/decline"),
    "api/v1/iris/task-drafts/<str:draft_batch_id>": route(
        "GET", "/api/v1/iris/task-drafts/00000000-0000-0000-0000-000000000000"
    ),
    "api/iris/task-drafts/<str:draft_batch_id>": route(
        "GET", "/api/iris/task-drafts/00000000-0000-0000-0000-000000000000"
    ),
    "api/v1/iris/task-drafts/<str:draft_batch_id>/confirm": route(
        "POST", "/api/v1/iris/task-drafts/00000000-0000-0000-0000-000000000000/confirm"
    ),
    "api/iris/task-drafts/<str:draft_batch_id>/confirm": route(
        "POST", "/api/iris/task-drafts/00000000-0000-0000-0000-000000000000/confirm"
    ),
    "api/v1/iris/task-drafts/<str:draft_batch_id>/discard": route(
        "POST", "/api/v1/iris/task-drafts/00000000-0000-0000-0000-000000000000/discard"
    ),
    "api/iris/task-drafts/<str:draft_batch_id>/discard": route(
        "POST", "/api/iris/task-drafts/00000000-0000-0000-0000-000000000000/discard"
    ),
    "api/v1/me/overtime": route("GET|POST", "/api/v1/me/overtime"),
    "api/v1/admin/overtime": route("GET", "/api/v1/admin/overtime"),
    "api/v1/admin/overtime/decision": route("POST", "/api/v1/admin/overtime/decision"),
    "api/v1/admin/kpi/rules": route("GET|POST", "/api/v1/admin/kpi/rules"),
    "api/v1/admin/kpi/rules/<str:rule_id>": route("PUT|DELETE", "/api/v1/admin/kpi/rules/missing"),
    "api/v1/admin/kpi/candidates": route("GET", "/api/v1/admin/kpi/candidates"),
    "api/v1/admin/kpi/candidates/<str:candidate_id>/decision": route(
        "POST", "/api/v1/admin/kpi/candidates/missing/decision"
    ),
    "api/v1/me/kpi/candidates": route("GET", "/api/v1/me/kpi/candidates"),
    "api/v1/admin/points/manual": route("POST", "/api/v1/admin/points/manual"),
    "api/v1/employees/<str:employee_id>/points": route("GET", "/api/v1/employees/IA-0000/points"),
    "api/v1/me/points": route("GET", "/api/v1/me/points"),
    "api/v1/leaderboards/kpi": route("GET", "/api/v1/leaderboards/kpi"),
    "api/v1/assistant/chat": route("POST", "/api/v1/assistant/chat"),
    "api/v1/assistant/capabilities": route("GET", "/api/v1/assistant/capabilities"),
    "api/v1/assistant/attachments": route("POST", "/api/v1/assistant/attachments"),
    "api/v1/assistant/attachments/<str:attachment_id>": route(
        "GET", "/api/v1/assistant/attachments/missing"
    ),
    "api/v1/assistant/attachments/<str:attachment_id>/status": route(
        "GET", "/api/v1/assistant/attachments/missing/status"
    ),
    "api/v1/assistant/voice": route("GET", "/api/v1/assistant/voice"),
    "api/v1/assistant/transcribe": route("POST", "/api/v1/assistant/transcribe"),
    "api/v1/assistant/tasks/optimize": route("POST", "/api/v1/assistant/tasks/optimize"),
    "api/v1/assistant/meetings/optimize": route("POST", "/api/v1/assistant/meetings/optimize"),
    "api/v1/assistant/conversations": route("GET", "/api/v1/assistant/conversations"),
    "api/v1/assistant/conversations/<str:conversation_id>": route(
        "GET|PATCH|DELETE", "/api/v1/assistant/conversations/missing"
    ),
    "^api/": route("GET|POST|PUT|PATCH|DELETE", "/api/v1/definitely-not-a-route", 404),
}

ADMIN_ROUTES = {
    pattern: spec for pattern, spec in ROUTES.items() if pattern.startswith("api/v1/admin")
}


def _view_methods(pattern) -> tuple[str, ...] | None:
    view_class = getattr(pattern.callback, "cls", None)
    if view_class is None:
        return None
    return tuple(method for method in HTTP_METHODS if hasattr(view_class, method.lower()))


def _call(client, method: str, path: str, data: dict | None = None):
    if method == "GET":
        return client.get(path)
    client.get("/api/v1/auth/csrf")  # unsafe calls need a fresh token after every login rotation
    return client.generic(
        method,
        path,
        json.dumps(data or {}),
        content_type="application/json",
        **csrf_headers(client),
    )


def test_url_inventory_is_current():
    actual = {str(pattern.pattern): pattern for pattern in urlpatterns}
    assert set(ROUTES) == set(actual), (
        f"unlisted: {sorted(set(actual) - set(ROUTES))}; stale: {sorted(set(ROUTES) - set(actual))}"
    )
    for pattern_string, spec in ROUTES.items():
        methods = _view_methods(actual[pattern_string])
        if methods is not None:
            assert methods == spec.methods, f"{pattern_string}: {methods} != {spec.methods}"


@pytest.mark.parametrize("route_spec", ROUTES.values(), ids=list(ROUTES))
def test_signed_out_sweep(route_spec: RouteSpec):
    response = _call(csrf_client(), route_spec.methods[0], route_spec.example)
    expected = route_spec.public_status if route_spec.public_status is not None else 401
    assert response.status_code == expected, (route_spec.example, response.status_code)
    if expected == 401:
        assert_error(response, 401, "unauthenticated")
    elif expected == 404:
        assert_error(response, 404, "not_found")


@pytest.fixture
def employee_client(company_a):
    return signed_in(make_user(company_a, "sweep.employee", role="employee"))


@pytest.mark.parametrize("route_spec", ADMIN_ROUTES.values(), ids=list(ADMIN_ROUTES))
def test_employee_is_forbidden_on_every_admin_route(employee_client, route_spec: RouteSpec):
    response = _call(employee_client, route_spec.methods[0], route_spec.example)
    assert_error(response, 403, "forbidden")


# Date and month parameters are not company-scoped resource IDs.
NON_RESOURCE_PARAMS = {
    "api/v1/me/reports/daily/<str:date>/draft",
    "api/v1/admin/payroll/<str:month>/finalize",
    "api/v1/admin/attendance/<str:employee_id>/<str:work_date>",
    "api/v1/admin/attendance/corrections/<str:correction_id>/approve",
    "api/v1/admin/attendance/corrections/<str:correction_id>/reject",
}

# pattern, actor, method, path template, body
FOREIGN_ROUTES = (
    (
        "api/v1/admin/employees/<str:employee_id>/productivity",
        "admin",
        "GET",
        "/api/v1/admin/employees/{employee}/productivity",
        None,
    ),
    (
        "api/v1/me/reports/daily/<str:report_id>/submit",
        "employee",
        "POST",
        "/api/v1/me/reports/daily/{daily_draft}/submit",
        None,
    ),
    (
        "api/v1/me/reports/periods/<str:report_id>",
        "employee",
        "PUT",
        "/api/v1/me/reports/periods/{period_draft}",
        None,
    ),
    (
        "api/v1/me/reports/periods/<str:report_id>/submit",
        "employee",
        "POST",
        "/api/v1/me/reports/periods/{period_draft}/submit",
        None,
    ),
    (
        "api/v1/reports/<str:report_id>",
        "employee",
        "GET",
        "/api/v1/reports/{daily_submitted}",
        None,
    ),
    (
        "api/v1/me/meetings/<str:meeting_id>",
        "employee",
        "PATCH",
        "/api/v1/me/meetings/{meeting}",
        None,
    ),
    (
        "api/v1/complaints/<str:complaint_id>",
        "employee",
        "GET",
        "/api/v1/complaints/{complaint}",
        None,
    ),
    (
        "api/v1/notifications/<str:notice_id>/read",
        "employee",
        "POST",
        "/api/v1/notifications/{employee_notice}/read",
        None,
    ),
    (
        "api/v1/admin/complaints/<str:complaint_id>/messages",
        "admin",
        "POST",
        "/api/v1/admin/complaints/{complaint}/messages",
        None,
    ),
    (
        "api/v1/admin/complaints/<str:complaint_id>/status",
        "admin",
        "PATCH",
        "/api/v1/admin/complaints/{complaint}/status",
        None,
    ),
    (
        "api/v1/me/breaks/<str:break_id>/stop",
        "employee",
        "POST",
        "/api/v1/me/breaks/{break}/stop",
        None,
    ),
    (
        "api/v1/admin/breaks/<str:break_id>/end",
        "admin",
        "POST",
        "/api/v1/admin/breaks/{break}/end",
        None,
    ),
    (
        "api/v1/employees/<str:employee_id>/salary",
        "employee",
        "GET",
        "/api/v1/employees/{employee}/salary",
        None,
    ),
    (
        "api/v1/employees/<str:employee_id>/salary/payslip",
        "employee",
        "GET",
        "/api/v1/employees/{employee}/salary/payslip",
        None,
    ),
    (
        "api/v1/admin/employees/<str:employee_id>/increments",
        "admin",
        "POST",
        "/api/v1/admin/employees/{employee}/increments",
        None,
    ),
    (
        "api/v1/admin/employees/<str:employee_id>/salary-changes",
        "admin",
        "POST",
        "/api/v1/admin/employees/{employee}/salary-changes",
        None,
    ),
    (
        "api/v1/admin/salary-changes/<str:change_id>",
        "admin",
        "DELETE",
        "/api/v1/admin/salary-changes/{salary_change}",
        None,
    ),
    (
        "api/v1/admin/employees/<str:employee_id>/temporary-password",
        "admin",
        "POST",
        "/api/v1/admin/employees/{employee}/temporary-password",
        None,
    ),
    (
        "api/v1/admin/employees/<str:employee_id>/two-factor/reset",
        "admin",
        "POST",
        "/api/v1/admin/employees/{employee}/two-factor/reset",
        None,
    ),
    (
        "api/v1/admin/departments/<str:public_id>",
        "admin",
        "PATCH",
        "/api/v1/admin/departments/{department}",
        None,
    ),
    ("api/v1/admin/roles/<str:public_id>", "admin", "PATCH", "/api/v1/admin/roles/{role}", None),
    (
        "api/v1/admin/employees/<str:employee_id>",
        "admin",
        "GET",
        "/api/v1/admin/employees/{employee}",
        None,
    ),
    (
        "api/v1/employees/<str:employee_id>/attendance",
        "employee",
        "GET",
        "/api/v1/employees/{employee}/attendance?month=2026-11",
        None,
    ),
    (
        "api/v1/admin/leave/<str:leave_id>/decision",
        "admin",
        "POST",
        "/api/v1/admin/leave/{leave}/decision",
        None,
    ),
    ("api/v1/me/tasks/<str:task_id>", "employee", "PATCH", "/api/v1/me/tasks/{task}", None),
    (
        "api/v1/me/tasks/<str:task_id>/date",
        "employee",
        "PATCH",
        "/api/v1/me/tasks/{task}/date",
        None,
    ),
    (
        "api/v1/me/tasks/<str:task_id>/status",
        "employee",
        "PATCH",
        "/api/v1/me/tasks/{task}/status",
        None,
    ),
    ("api/v1/admin/tasks/<str:task_id>", "admin", "GET", "/api/v1/admin/tasks/{task}", None),
    ("api/v1/tasks/<str:task_id>/start", "employee", "POST", "/api/v1/tasks/{task}/start", None),
    ("api/tasks/<str:task_id>/start", "employee", "POST", "/api/tasks/{task}/start", None),
    (
        "api/v1/tasks/<str:task_id>/decline",
        "employee",
        "POST",
        "/api/v1/tasks/{task}/decline",
        None,
    ),
    (
        "api/tasks/<str:task_id>/decline",
        "employee",
        "POST",
        "/api/tasks/{task}/decline",
        None,
    ),
    (
        "api/v1/iris/task-drafts/<str:draft_batch_id>",
        "employee",
        "GET",
        "/api/v1/iris/task-drafts/{draft}",
        None,
    ),
    (
        "api/iris/task-drafts/<str:draft_batch_id>",
        "employee",
        "GET",
        "/api/iris/task-drafts/{draft}",
        None,
    ),
    (
        "api/v1/iris/task-drafts/<str:draft_batch_id>/confirm",
        "employee",
        "POST",
        "/api/v1/iris/task-drafts/{draft}/confirm",
        None,
    ),
    (
        "api/iris/task-drafts/<str:draft_batch_id>/confirm",
        "employee",
        "POST",
        "/api/iris/task-drafts/{draft}/confirm",
        None,
    ),
    (
        "api/v1/iris/task-drafts/<str:draft_batch_id>/discard",
        "employee",
        "POST",
        "/api/v1/iris/task-drafts/{draft}/discard",
        None,
    ),
    (
        "api/iris/task-drafts/<str:draft_batch_id>/discard",
        "employee",
        "POST",
        "/api/iris/task-drafts/{draft}/discard",
        None,
    ),
    (
        "api/v1/admin/kpi/rules/<str:rule_id>",
        "admin",
        "PUT",
        "/api/v1/admin/kpi/rules/{rule}",
        None,
    ),
    (
        "api/v1/admin/kpi/candidates/<str:candidate_id>/decision",
        "admin",
        "POST",
        "/api/v1/admin/kpi/candidates/{candidate}/decision",
        {"status": "approved"},
    ),
    (
        "api/v1/employees/<str:employee_id>/points",
        "employee",
        "GET",
        "/api/v1/employees/{employee}/points",
        None,
    ),
    (
        "api/v1/assistant/conversations/<str:conversation_id>",
        "employee",
        "GET",
        "/api/v1/assistant/conversations/{conversation}",
        None,
    ),
    (
        "api/v1/assistant/attachments/<str:attachment_id>",
        "employee",
        "GET",
        "/api/v1/assistant/attachments/{attachment}",
        None,
    ),
    (
        "api/v1/assistant/attachments/<str:attachment_id>/status",
        "employee",
        "GET",
        "/api/v1/assistant/attachments/{attachment}/status",
        None,
    ),
)


def test_foreign_inventory_covers_every_resource_detail():
    resource_details = {
        pattern for pattern in ROUTES if "<str:" in pattern and pattern not in NON_RESOURCE_PARAMS
    }
    assert {row[0] for row in FOREIGN_ROUTES} == resource_details


def _tenant_employee(company, code, username, department_id, role_id):
    department = Department.all_companies.create(
        company=company,
        public_id=department_id,
        name=department_id,
        normalized_name=department_id,
    )
    job_role = JobRole.all_companies.create(
        company=company,
        public_id=role_id,
        name=role_id,
        normalized_name=role_id,
        department=department,
    )
    user = make_user(company, username, role="employee")
    employee = Employee.all_companies.create(
        company=company,
        employee_code=code,
        user=user,
        department=department,
        job_role=job_role,
        joining_date=dt.date(2025, 1, 1),
        base_salary=30000,
        office_start=dt.time(10),
        office_end=dt.time(19),
        working_hours=8,
        weekly_off=["fri"],
    )
    return user, employee, department, job_role


@pytest.fixture
def foreign_sweep(company_a, company_b):
    _, a_employee, _, _ = _tenant_employee(
        company_a, "IA-0002", "sweep.foreign.employee", "a-sweep-dept", "a-sweep-role"
    )
    a_admin = make_user(company_a, "sweep.foreign.admin", role="admin")
    admin_client = signed_in(a_admin)
    AuthChallenge.all_companies.filter(user=a_admin).update(
        reauth_purpose="credential_admin",
        reauth_expires_at=timezone.now() + dt.timedelta(minutes=5),
    )

    b_admin = make_user(company_b, "foreign.admin", role="admin")
    b_user, b_employee, b_department, b_job_role = _tenant_employee(
        company_b, "IA-9001", "foreign.employee", "b-dept-1", "b-role-1"
    )

    daily_draft = DailyReport.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-daily-draft",
        report_date=dt.date(2026, 11, 16),
        name_snapshot="Foreign Employee",
        username_snapshot=b_user.username,
        role_snapshot="employee",
    )
    daily_submitted = DailyReport.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-daily-submitted",
        report_date=dt.date(2026, 11, 15),
        name_snapshot="Foreign Employee",
        username_snapshot=b_user.username,
        role_snapshot="employee",
        status="submitted",
        submitted_at=timezone.now(),
    )
    period_draft = PeriodReport.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="weekly:b-period-draft",
        kind="weekly",
        period_from=dt.date(2026, 11, 9),
        period_to=dt.date(2026, 11, 15),
        name_snapshot="Foreign Employee",
        username_snapshot=b_user.username,
        role_snapshot="employee",
        source_version="auto",
    )
    PeriodReport.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="weekly:b-period-submitted",
        kind="weekly",
        period_from=dt.date(2026, 11, 2),
        period_to=dt.date(2026, 11, 8),
        name_snapshot="Foreign Employee",
        username_snapshot=b_user.username,
        role_snapshot="employee",
        source_version="auto",
        status="submitted",
        submitted_at=timezone.now(),
    )
    start = dt.datetime(2026, 11, 17, 4, tzinfo=dt.UTC)
    meeting = Meeting.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-meeting-1",
        work_date=dt.date(2026, 11, 17),
        title="Foreign meeting",
        start_at=start,
        end_at=start + dt.timedelta(hours=1),
    )
    complaint = Complaint.all_companies.create(
        company=company_b,
        public_id="b-complaint-1",
        author=b_user,
        title="Foreign complaint",
        category="Other",
        body="Foreign body",
        raised_at=timezone.now(),
    )
    employee_notice = Notification.all_companies.create(
        company=company_b,
        public_id="b-notice-employee",
        event_key="b-notice-employee",
        title="Foreign notice",
        body="Foreign body",
        audience="employee",
        occurred_at=timezone.now(),
    )
    NotificationReceipt.all_companies.create(
        company=company_b, notification=employee_notice, user=b_user
    )
    admin_notice = Notification.all_companies.create(
        company=company_b,
        public_id="b-notice-admin",
        event_key="b-notice-admin",
        title="Foreign notice",
        body="Foreign body",
        audience="admin",
        occurred_at=timezone.now(),
    )
    NotificationReceipt.all_companies.create(
        company=company_b, notification=admin_notice, user=b_admin
    )
    break_entry = BreakEntry.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-break-1",
        started_at=timezone.now(),
    )
    salary_change = SalaryChange.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-salary-1",
        old_amount=1000,
        new_amount=2000,
        change_type="correction",
        amount=2000,
        effective_month="2026-11",
        reason="x",
        changed_by=b_admin,
    )
    leave = LeaveRequest.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-leave-1",
        from_date=dt.date(2026, 11, 20),
        to_date=dt.date(2026, 11, 21),
        reason="Foreign leave",
        requested_at=timezone.now(),
    )
    task = Task.all_companies.create(
        company=company_b,
        employee=b_employee,
        created_by=b_admin,
        public_id="b-task-1",
        title="Foreign task",
        due_date=dt.date(2026, 11, 30),
        original_due=dt.date(2026, 11, 30),
    )
    rule = KpiRule.all_companies.create(
        company=company_b,
        public_id="b-rule-1",
        name="Foreign rule",
        event="check_in",
        condition="late_minutes",
        threshold=10,
        direction="deduct",
        points=1,
        max_per_day=1,
    )
    automatic_event = AutomaticEvent.all_companies.create(
        company=company_b,
        employee=b_employee,
        public_id="b-event-1",
        event_date=dt.date(2026, 11, 17),
        event="check_in",
        condition="late_minutes",
        value=10,
    )
    candidate = KpiCandidate.all_companies.create(
        company=company_b,
        employee=b_employee,
        automatic_event=automatic_event,
        public_id="b-candidate-1",
        rule_key=rule.public_id,
        rule_version="v1",
        rule_name=rule.name,
        event_date=dt.date(2026, 11, 17),
        proposed_points=1,
        reason="Foreign candidate",
    )
    sync_run = SyncRun.all_companies.create(
        company=company_b,
        public_id="b-sync-1",
        status="queued",
        started_at=timezone.now(),
    )
    conversation = Conversation.all_companies.create(
        company=company_b, user=b_user, title="Foreign Iris chat"
    )
    attachment = Attachment.all_companies.create(
        company=company_b,
        user=b_user,
        kind="image",
        mime_type="image/png",
        original_name="foreign.png",
        storage_path="iris_attachments/0/foreign.png",
        size_bytes=123,
    )
    draft = IrisTaskDraft.all_companies.create(
        company=company_b,
        user=b_user,
        expires_at=timezone.now() + dt.timedelta(minutes=30),
        payload=[{"index": 0, "improvedTitle": "Foreign task", "durationMinutes": 60}],
    )

    return {
        "employee_client": signed_in(a_employee.user),
        "admin_client": admin_client,
        "ids": {
            "daily_draft": daily_draft.public_id,
            "daily_submitted": daily_submitted.public_id,
            "period_draft": period_draft.public_id,
            "meeting": meeting.public_id,
            "complaint": complaint.public_id,
            "employee_notice": employee_notice.public_id,
            "admin_notice": admin_notice.public_id,
            "break": break_entry.public_id,
            "salary_change": salary_change.public_id,
            "attachment": str(attachment.public_id),
            "employee": b_employee.employee_code,
            "department": b_department.public_id,
            "role": b_job_role.public_id,
            "leave": leave.public_id,
            "task": task.public_id,
            "draft": str(draft.id),
            "rule": rule.public_id,
            "candidate": candidate.public_id,
            "sync": sync_run.public_id,
            "conversation": str(conversation.public_id),
        },
    }


@pytest.mark.parametrize("foreign_route", FOREIGN_ROUTES, ids=[row[0] for row in FOREIGN_ROUTES])
def test_foreign_company_detail_is_404(foreign_sweep, foreign_route):
    _, actor, method, template, body = foreign_route
    path = template.format(**foreign_sweep["ids"])
    response = _call(foreign_sweep[f"{actor}_client"], method, path, body)
    assert_error(response, 404, "not_found")


def test_foreign_sync_status_is_404(foreign_sweep):
    response = foreign_sweep["admin_client"].get(
        f"/api/v1/admin/attendance/sync-status?id={foreign_sweep['ids']['sync']}"
    )
    assert_error(response, 404, "not_found")
