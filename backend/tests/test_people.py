"""B3: departments, roles, employees, username availability, session user, /me/password."""

import datetime as dt
import io
import json

import pytest
from django.core.management import call_command
from django.utils import timezone

from accounts.models import AuthChallenge, User
from core.models import AuditEvent, Company
from people.models import Department, Employee, EmployeeScheduleVersion
from tests.conftest import csrf_client, csrf_headers, make_employee, make_user, post, signed_in
from tests.test_endpoints import assert_error

pytestmark = pytest.mark.django_db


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
def other_company():
    company = Company.objects.create(name="Other Co", slug="other-co")
    admin = make_user(company, "other.admin", role="admin")
    make_employee(company, "IA-5001", "outsider.one")
    return company, admin


def patch(client, url, data):
    client.get("/api/v1/auth/csrf")
    return client.patch(
        url, json.dumps(data), content_type="application/json", **csrf_headers(client)
    )


def new_employee(**overrides):
    body = {
        "id": "IA-2001",
        "fullName": "New Person",
        "username": "new.person",
        "departmentId": "graphic-design",
        "roleId": "graphic-designer",
        "joiningDate": "2026-11-01",
        "baseSalary": 30000,
        "fingerprintId": "",
        "reportsTo": "",
        "workingHours": 8,
        "officeStart": "10:00",
        "officeEnd": "19:00",
        "graceMinutes": 10,
        "weeklyOff": ["fri"],
        "status": "active",
    }
    body.update(overrides)
    return body


ENDPOINTS = [
    ("get", "/api/v1/admin/departments"),
    ("post", "/api/v1/admin/departments"),
    ("patch", "/api/v1/admin/departments/graphic-design"),
    ("get", "/api/v1/admin/roles"),
    ("post", "/api/v1/admin/roles"),
    ("patch", "/api/v1/admin/roles/media-buyer"),
    ("get", "/api/v1/admin/employees"),
    ("post", "/api/v1/admin/employees"),
    ("get", "/api/v1/admin/employees/IA-1024"),
    ("patch", "/api/v1/admin/employees/IA-1024"),
    ("get", "/api/v1/admin/employees/username-available?username=x"),
]


def call(client, method, url):
    if method == "get":
        return client.get(url)
    if method == "post":
        return post(client, url, {})
    return patch(client, url, {})


# --- access ---


@pytest.mark.parametrize(("method", "url"), ENDPOINTS)
def test_people_endpoints_signed_out_401(method, url):
    assert_error(call(csrf_client(), method, url), 401, "unauthenticated")


@pytest.mark.parametrize(("method", "url"), ENDPOINTS)
def test_people_endpoints_employee_403(rahim, method, url):
    assert_error(call(rahim, method, url), 403, "forbidden")


def test_people_endpoints_unfinished_sign_in_401():
    client = signed_in(User.objects.get(username="sadia.karim"), step="verify")
    assert_error(client.get("/api/v1/admin/employees"), 401, "unauthenticated")


# --- departments and roles ---


def test_departments_list_matches_mock(sadia):
    rows = sadia.get("/api/v1/admin/departments").json()
    assert len(rows) == 6
    assert {
        "id": "digital-marketing",
        "name": "Digital Marketing",
        "shortName": "Digital Mktg",
        "leadId": "IA-1003",
    } in rows
    assert {"id": "hr-operations", "name": "HR & Operations"} in rows


def test_department_create_rename_and_duplicates(sadia):
    created = post(sadia, "/api/v1/admin/departments", {"name": "  Studio  "})
    assert created.status_code == 201 and created.json() == {"id": "studio", "name": "Studio"}
    duplicate = post(sadia, "/api/v1/admin/departments", {"name": "STUDIO"})
    assert "name" in assert_error(duplicate, 422, "validation")["errors"]
    renamed = patch(sadia, "/api/v1/admin/departments/studio", {"name": "Studio Two"})
    assert renamed.json() == {"id": "studio", "name": "Studio Two"}
    assert AuditEvent.all_companies.filter(subject_public_id="studio").count() == 2


def test_department_validation(sadia):
    assert_error(post(sadia, "/api/v1/admin/departments", {"name": ""}), 422, "validation")
    long = post(sadia, "/api/v1/admin/departments", {"name": "x" * 81})
    assert_error(long, 422, "validation")
    extra = post(sadia, "/api/v1/admin/departments", {"name": "Ok", "companyId": "x"})
    assert "companyId" in assert_error(extra, 422, "validation")["errors"]


def test_roles_create_edit_and_references(sadia):
    created = post(
        sadia, "/api/v1/admin/roles", {"name": "Illustrator", "departmentId": "graphic-design"}
    )
    assert created.status_code == 201
    assert created.json() == {
        "id": "illustrator",
        "name": "Illustrator",
        "departmentId": "graphic-design",
    }
    bad = post(sadia, "/api/v1/admin/roles", {"name": "Other", "departmentId": "nope"})
    assert "departmentId" in assert_error(bad, 422, "validation")["errors"]
    moved = patch(
        sadia,
        "/api/v1/admin/roles/illustrator",
        {"name": "Illustrator", "departmentId": "video-editing"},
    )
    assert moved.json()["departmentId"] == "video-editing"
    assert len(sadia.get("/api/v1/admin/roles").json()) == 14


def test_foreign_or_missing_department_and_role_are_404(sadia, other_company):
    assert_error(
        patch(sadia, "/api/v1/admin/departments/dept-x", {"name": "Hijack"}), 404, "not_found"
    )
    assert_error(
        patch(
            sadia,
            "/api/v1/admin/roles/role-x",
            {"name": "Hijack", "departmentId": "graphic-design"},
        ),
        404,
        "not_found",
    )
    assert_error(patch(sadia, "/api/v1/admin/departments/missing", {"name": "X"}), 404, "not_found")


def test_role_cannot_use_another_companys_department(sadia, other_company):
    bad = post(sadia, "/api/v1/admin/roles", {"name": "Spy", "departmentId": "dept-x"})
    assert "departmentId" in assert_error(bad, 422, "validation")["errors"]


# --- employees: read ---


def test_employee_list_is_the_mock_roster(sadia):
    rows = sadia.get("/api/v1/admin/employees").json()
    assert len(rows) == 27
    assert [r["id"] for r in rows] == sorted(r["id"] for r in rows)
    assert all("password" not in json.dumps(r).lower() for r in rows)


def test_employee_detail_exact_json(sadia, monkeypatch):
    import datetime as dt

    import attendance.views

    # Stable historical date with no punches; seed_demo also checks people in today.
    monkeypatch.setattr(attendance.views, "business_today", lambda: dt.date(2026, 11, 11))
    assert sadia.get("/api/v1/admin/employees/IA-1024").json() == {
        "id": "IA-1024",
        "fullName": "Rahim Uddin",
        "username": "rahim.uddin",
        "departmentId": "digital-marketing",
        "roleId": "media-buyer",
        "joiningDate": "2025-01-12",
        "baseSalary": 32000,
        "workingHours": 8,
        "officeStart": "10:00",
        "officeEnd": "19:00",
        "graceMinutes": 10,
        "weeklyOff": ["fri"],
        "status": "active",
        "twoFactor": "on",
        "todayStatus": "absent",
        "avatarTone": "peach",
    }
    ayesha = sadia.get("/api/v1/admin/employees/IA-1028").json()
    assert ayesha["twoFactor"] == "not_set" and ayesha["fingerprintId"] == "STL-0428"


def test_missing_or_foreign_employee_is_404(sadia, other_company):
    assert_error(sadia.get("/api/v1/admin/employees/IA-9999"), 404, "not_found")
    assert_error(sadia.get("/api/v1/admin/employees/IA-5001"), 404, "not_found")
    assert_error(
        patch(sadia, "/api/v1/admin/employees/IA-5001", new_employee(id="IA-5001")),
        404,
        "not_found",
    )


def test_two_company_isolation_of_the_roster(other_company):
    _, admin = other_company
    rows = signed_in(admin).get("/api/v1/admin/employees").json()
    assert [r["id"] for r in rows] == ["IA-5001"]
    assert signed_in(admin).get("/api/v1/admin/departments").json() == [
        {"id": "dept-x", "name": "Dept X"}
    ]


# --- employees: create ---


def test_create_with_temporary_password_starts_first_login(sadia):
    response = post(sadia, "/api/v1/admin/employees", new_employee(tempPassword="Temp@Pass9"))
    assert response.status_code == 201
    body = response.json()
    assert body["id"] == "IA-2001" and body["twoFactor"] == "not_set"
    assert "Temp@Pass9" not in response.content.decode()
    assert (
        EmployeeScheduleVersion.all_companies.filter(employee__employee_code="IA-2001").count() == 1
    )
    assert AuditEvent.all_companies.filter(
        action="employee.created", subject_public_id="IA-2001"
    ).exists()

    client = csrf_client()
    login = post(client, "/api/v1/auth/login", {"username": "new.person", "password": "Temp@Pass9"})
    assert login.json()["authStep"] == "new_password" and login.json()["firstLogin"] is True
    assert login.json()["employeeId"] == "IA-2001"


def test_create_without_password_is_credential_pending(sadia):
    assert post(sadia, "/api/v1/admin/employees", new_employee()).status_code == 201
    user = User.objects.get(username="new.person")
    assert not user.credential_ready and not user.has_usable_password()


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"id": "IA-12"}, "id"),
        ({"id": "IA-1024"}, "id"),
        ({"username": "Bad User"}, "username"),
        ({"username": "sadia.karim"}, "username"),
        ({"departmentId": "nope"}, "departmentId"),
        ({"roleId": "nope"}, "roleId"),
        ({"joiningDate": "2026-02-30"}, "joiningDate"),
        ({"baseSalary": -1}, "baseSalary"),
        ({"workingHours": 10}, "officeEnd"),
        ({"officeEnd": "09:00"}, "officeEnd"),
        ({"graceMinutes": 61}, "graceMinutes"),
        ({"weeklyOff": []}, "weeklyOff"),
        ({"weeklyOff": ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]}, "weeklyOff"),
        ({"reportsTo": "IA-2001"}, "reportsTo"),
        ({"reportsTo": "IA-5001"}, "reportsTo"),
        ({"status": "fired"}, "status"),
        ({"tempPassword": "weak"}, "tempPassword"),
        ({"role": "admin"}, "role"),
    ],
)
def test_create_validation(sadia, other_company, overrides, field):
    response = post(sadia, "/api/v1/admin/employees", new_employee(**overrides))
    assert field in assert_error(response, 422, "validation")["errors"]
    assert not Employee.all_companies.filter(employee_code="IA-2001").exists()


def test_weekly_off_is_deduplicated(sadia):
    body = post(
        sadia, "/api/v1/admin/employees", new_employee(weeklyOff=["sat", "fri", "fri"])
    ).json()
    assert body["weeklyOff"] == ["fri", "sat"]


# --- employees: edit ---


def test_edit_employee(sadia):
    current = sadia.get("/api/v1/admin/employees/IA-1024").json()
    changes = {
        k: current[k]
        for k in (
            "id",
            "fullName",
            "username",
            "departmentId",
            "roleId",
            "joiningDate",
            "baseSalary",
            "workingHours",
            "officeStart",
            "officeEnd",
            "graceMinutes",
            "weeklyOff",
            "status",
        )
    }
    changes.update(
        fullName="Rahim U.",
        baseSalary=35000,
        officeStart="09:00",
        officeEnd="18:00",
        reportsTo="IA-1003",
        fingerprintId="1024",
    )
    response = patch(sadia, "/api/v1/admin/employees/IA-1024", changes)
    body = response.json()
    assert body["fullName"] == "Rahim U." and body["baseSalary"] == 35000
    assert body["reportsTo"] == "IA-1003" and body["fingerprintId"] == "1024"
    assert (
        EmployeeScheduleVersion.all_companies.filter(employee__employee_code="IA-1024").count() == 1
    )
    audit = AuditEvent.all_companies.get(action="employee.updated")
    assert audit.metadata["baseSalary"] == {"old": "32000.00", "new": "35000"}

    mismatch = patch(sadia, "/api/v1/admin/employees/IA-1024", {**changes, "id": "IA-1025"})
    assert "id" in assert_error(mismatch, 422, "validation")["errors"]
    temp = patch(
        sadia, "/api/v1/admin/employees/IA-1024", {**changes, "tempPassword": "Temp@Pass9"}
    )
    assert "tempPassword" in assert_error(temp, 422, "validation")["errors"]


def test_username_available(sadia):
    def check(query):
        return sadia.get(f"/api/v1/admin/employees/username-available?{query}")

    assert check("username=brand.new").json() is True
    assert check("username=rahim.uddin").json() is False
    assert check("username=rahim.uddin&excludeId=IA-1024").json() is True
    assert check("username=sadia.karim").json() is False
    assert (
        "excludeId"
        in assert_error(check("username=x&excludeId=IA-9999"), 422, "validation")["errors"]
    )
    assert "username" in assert_error(check(""), 422, "validation")["errors"]


# --- session user and admin targets ---


def test_session_user_has_employee_id_and_job_subtitle(rahim, sadia):
    me = rahim.get("/api/v1/auth/me").json()
    assert me["employeeId"] == "IA-1024" and me["subtitle"] == "Media Buyer · Digital Marketing"
    admin = sadia.get("/api/v1/auth/me").json()
    assert "employeeId" not in admin and admin["subtitle"] == "Admin"


def _grant_credential_admin(username="sadia.karim"):
    AuthChallenge.all_companies.filter(user__username=username).update(
        reauth_purpose="credential_admin",
        reauth_expires_at=timezone.now() + dt.timedelta(minutes=5),
    )


def test_admin_target_by_employee_id(sadia, other_company):
    _grant_credential_admin()
    response = post(
        sadia, "/api/v1/admin/employees/IA-1024/two-factor/reset", {"reason": "Phone lost"}
    )
    assert response.status_code == 200 and "resets" in response.json()  # AdminData
    _grant_credential_admin()
    by_username = post(
        sadia, "/api/v1/admin/employees/rahim.uddin/two-factor/reset", {"reason": "x"}
    )
    assert_error(by_username, 404, "not_found")
    assert_error(
        post(sadia, "/api/v1/admin/employees/IA-5001/two-factor/reset", {"reason": "x"}),
        404,
        "not_found",
    )


# --- /me/password ---


def test_me_password_change(rahim):
    other = signed_in(User.objects.get(username="rahim.uddin"))
    wrong = post(rahim, "/api/v1/me/password", {"current": "Nope@Pass1", "next": "Brand@New22"})
    assert assert_error(wrong, 422, "invalid_credentials")["details"] == {"attemptsLeft": 4}
    weak = post(rahim, "/api/v1/me/password", {"current": "Ember@Field9", "next": "weak"})
    assert "next" in assert_error(weak, 422, "validation")["errors"]

    ok = post(rahim, "/api/v1/me/password", {"current": "Ember@Field9", "next": "Brand@New22"})
    assert ok.status_code == 200 and ok.json()["data"]["employee"]["id"] == "IA-1024"
    assert rahim.get("/api/v1/auth/me").status_code == 200  # this session stays signed in
    assert_error(other.get("/api/v1/auth/me"), 401, "unauthenticated")  # others revoked
    assert User.objects.get(username="rahim.uddin").check_password("Brand@New22")
    assert (
        AuthChallenge.all_companies.filter(
            user__username="rahim.uddin", revoked_at__isnull=True
        ).count()
        == 1
    )


def test_me_password_is_employee_only(sadia):
    response = post(sadia, "/api/v1/me/password", {"current": "Glass@Sky7", "next": "Brand@New22"})
    assert_error(response, 403, "forbidden")
    assert_error(post(csrf_client(), "/api/v1/me/password", {}), 401, "unauthenticated")


def test_department_lead_points_at_employee(sadia):
    lead = Department.all_companies.get(public_id="graphic-design").lead_employee
    assert lead.employee_code == "IA-1001"
