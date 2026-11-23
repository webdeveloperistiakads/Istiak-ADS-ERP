"""Local demo data matching the frontend demo logins (frontend/.../mock/data/demo-accounts.ts).

Development only: the command refuses to run unless DEBUG is on. These are public, fake
credentials; production companies are created with `bootstrap_company` (planned) instead.
"""

import datetime as dt

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts import twofactor
from accounts.models import AuthChallenge, AuthLockout, User
from attendance.demo import seed_attendance, seed_leave, seed_today_checkins
from complaints.demo import clear_complaints, seed_complaints
from core.models import Company, CompanySettings
from kpi.demo import clear_kpi, seed_kpi
from payroll.demo import clear_payroll, seed_salary
from people import demo_data
from people.models import Department, Employee, JobRole
from people.validation import normalize_name
from reports.demo import clear_reports, seed_period_reports, seed_reports
from tasks.demo import seed_tasks

DEFAULT_JOINING = "2024-01-01"  # the mock has no joining date for most of the roster

DEMO_COMPANY = {"slug": "istiak-ads-demo", "name": "Istiak Ads (Demo)"}

DEMO_USERS = [
    {
        "username": "sadia.karim",
        "password": "Glass@Sky7",
        "full_name": "Sadia Karim",
        "role": "admin",
        "avatar_tone": "sky",
        "onboarded": True,
        # Public demo secret (dev only). Add it to Google Authenticator from the printed link.
        "totp_secret": "LAOQIEEV7CBLUYFANHGY3ZIM3UR6R63Y",
    },
    {
        "username": "rahim.uddin",
        "password": "Ember@Field9",
        "full_name": "Rahim Uddin",
        "role": "employee",
        "avatar_tone": "peach",
        "onboarded": True,
        "totp_secret": "NV5FSWL4JH7PV5VFBJW3CSQFTRXXAYUT",
    },
    {
        # First login: must set a new password and enrol 2FA (flow arrives in B2).
        "username": "ayesha.siddika",
        "password": "Willow@Tide3",
        "full_name": "Ayesha Siddika",
        "role": "employee",
        "avatar_tone": "pink",
        "onboarded": False,
        "totp_secret": None,
    },
]


class Command(BaseCommand):
    help = "Create or reset the local demo company and the Sadia/Rahim/Ayesha demo users."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("seed_demo only runs with DEBUG on (local development).")

        company, _ = Company.objects.update_or_create(
            slug=DEMO_COMPANY["slug"], defaults={"name": DEMO_COMPANY["name"]}
        )
        now = timezone.now()
        for spec in DEMO_USERS:
            user = User.objects.filter(username=spec["username"]).first()
            if user is not None and user.company_id != company.company_id:
                raise CommandError(f"{spec['username']} already belongs to another company.")
            if user is None:
                user = User(username=spec["username"], company=company)
            user.full_name = spec["full_name"]
            user.role = spec["role"]
            user.avatar_tone = spec["avatar_tone"]
            user.is_active = True
            user.credential_ready = True
            user.must_change_password = not spec["onboarded"]
            user.password_changed_at = now if spec["onboarded"] else None
            user.onboarding_completed_at = now if spec["onboarded"] else None
            user.set_password(spec["password"])
            user.save()
            # Fresh start: no stale sign-ins or lockouts from earlier local testing.
            AuthChallenge.all_companies.filter(user=user, revoked_at__isnull=True).update(
                revoked_at=now
            )
            AuthLockout.objects.filter(user=user).delete()
            twofactor.invalidate_backup_codes(user)
            if spec["totp_secret"]:
                twofactor.set_confirmed_secret(user, spec["totp_secret"])
            else:
                twofactor.remove_totp(user)  # first login sets up a new authenticator
            self.stdout.write(f"  {user.username} ({user.role}) password: {spec['password']}")
            if spec["totp_secret"]:
                self.stdout.write(f"    authenticator key: {spec['totp_secret']}")
                uri = twofactor.otpauth_uri(user, spec["totp_secret"])
                self.stdout.write(f"    otpauth link:      {uri}")
            else:
                self.stdout.write("    first login: change password, then scan the setup QR")

        CompanySettings.all_companies.get_or_create(
            company=company,
            defaults={"office_start": dt.time(10), "office_end": dt.time(19)},
        )
        clear_payroll(company)
        clear_reports(company)
        clear_complaints(company)
        count = _seed_people(company)
        self.stdout.write(f"  roster: {count} employees, departments and roles from the mock")
        clear_kpi(company)  # KPI rows reference overtime, which attendance reseeds
        days, overtime = seed_attendance(company)
        leave_count = seed_leave(company, User.objects.get(username="sadia.karim"))
        self.stdout.write(f"  leave: {leave_count} requests (approved, rejected and pending)")
        self.stdout.write(f"  tasks: {seed_tasks(company)} (board totals as in the mock)")
        rules, points, pending = seed_kpi(company)
        self.stdout.write(f"  salary: {seed_salary(company)} increments and mock salary history")
        reports, meetings = seed_reports(company)
        self.stdout.write(f"  reports: {reports} daily reports, {meetings} meetings")
        self.stdout.write(f"  period reports: {seed_period_reports(company)} weekly/monthly")
        self.stdout.write(f"  complaints: {seed_complaints(company)} from the mock inbox")
        self.stdout.write(f"  kpi: {rules} rules, {points} ledger points, {pending} pending")
        self.stdout.write(
            f"  attendance: {days} employee-days (1-10 Nov 2026), {overtime} overtime"
        )
        self.stdout.write(f"  today: {seed_today_checkins(company)} active employees checked in")
        self.stdout.write(self.style.SUCCESS(f"Demo company '{company.name}' is ready."))


def _seed_people(company) -> int:
    """Departments, roles and the mock roster. Only Rahim and Ayesha can sign in."""
    company_id = company.company_id
    departments = {}
    for public_id, name, short_name, _lead in demo_data.DEPARTMENTS:
        departments[public_id], _ = Department.all_companies.update_or_create(
            company_id=company_id,
            public_id=public_id,
            defaults={
                "name": name,
                "normalized_name": normalize_name(name),
                "short_name": short_name,
            },
        )
    roles = {}
    for public_id, name, department_id in demo_data.ROLES:
        roles[public_id], _ = JobRole.all_companies.update_or_create(
            company_id=company_id,
            public_id=public_id,
            defaults={
                "name": name,
                "normalized_name": normalize_name(name),
                "department": departments[department_id],
            },
        )
    employees = {}
    for code, name, username, dept, role, salary, start, end, tone, extra in demo_data.EMPLOYEES:
        user = User.objects.filter(username=username).first()
        if user is None:
            user = User(company_id=company_id, username=username, role="employee")
            user.set_unusable_password()  # roster only: no sign-in
            user.credential_ready = False
        user.full_name, user.avatar_tone = name, tone
        user.save()
        employees[code], _ = Employee.all_companies.update_or_create(
            company_id=company_id,
            employee_code=code,
            defaults={
                "user": user,
                "department": departments[dept],
                "job_role": roles[role],
                "joining_date": dt.date.fromisoformat(extra.get("joiningDate", DEFAULT_JOINING)),
                "base_salary": salary,
                "office_start": dt.time.fromisoformat(start),
                "office_end": dt.time.fromisoformat(end),
                "working_hours": 8,
                "grace_minutes": 10,
                "weekly_off": ["fri"],
                "fingerprint_id": extra.get("fingerprintId", ""),
                "status": extra.get("status", "active"),
            },
        )
    for public_id, _name, _short, lead in demo_data.DEPARTMENTS:
        departments[public_id].lead_employee = employees.get(lead)
        departments[public_id].save()
    return len(employees)
