"""One-off cleanup: delete the demo company and the demo employee left in the real company.

Dry run unless --apply. Database only: nothing is sent to RAMS or the device. The demo company
goes completely. In the real company only IA-9901, its login and rows hanging off those two are
deleted; its department, job role, audit events and raw punches no longer assigned to it stay.
Append-only guards are bypassed on purpose.
"""

from django.apps import apps
from django.contrib.sessions.models import Session
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts.models import User
from core.models import Company
from people.models import Employee

DEMO_COMPANY = ("istiak-ads-demo", "Istiak Ads (Demo)")
REAL_SLUG = "istiak-ads"
EMPLOYEE_CODE, USERNAME = "IA-9901", "demo_employee"


def demo_company_rows():
    """{model: primary keys} of everything in the demo company, including the company row."""
    slug, name = DEMO_COMPANY
    company = Company.objects.filter(slug=slug).first()
    if company is None:
        return {}
    if company.name != name:
        raise CommandError(f"Company {slug!r} is not named {name!r}.")
    rows = {}
    for model in apps.get_models(include_auto_created=True):
        if model is Company:
            continue
        if any(f.attname == "company_id" for f in model._meta.concrete_fields):
            pks = set(
                model._base_manager.filter(company_id=company.pk).values_list("pk", flat=True)
            )
            if pks:
                rows[model] = pks
    rows[Company] = {company.pk}
    return rows


def demo_employee_rows():
    """{model: primary keys} of IA-9901, its login and every row that references them."""
    employee = Employee.all_companies.filter(
        company__slug=REAL_SLUG, employee_code=EMPLOYEE_CODE
    ).first()
    if employee is None:
        return {}
    if employee.user.username != USERNAME:
        raise CommandError(f"{EMPLOYEE_CODE} does not belong to the login {USERNAME!r}.")
    rows = {Employee: {employee.pk}, User: {employee.user_id}}
    grew = True
    while grew:
        grew = False
        for model in apps.get_models(include_auto_created=True):
            for field in model._meta.concrete_fields:
                if field.related_model not in rows:
                    continue
                found = set(
                    model._base_manager.filter(
                        **{f"{field.name}__pk__in": rows[field.related_model]}
                    ).values_list("pk", flat=True)
                )
                if found - rows.get(model, set()):
                    rows[model] = rows.get(model, set()) | found
                    grew = True
    if rows[Employee] != {employee.pk} or rows[User] != {employee.user_id}:
        raise CommandError("Another employee or login depends on the demo employee.")
    return rows


class Command(BaseCommand):
    help = "Delete the demo company and demo employee IA-9901 (dry run unless --apply)."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Delete the listed rows.")

    @transaction.atomic
    def handle(self, *args, **options):
        scopes = {
            DEMO_COMPANY[1]: demo_company_rows(),
            f"{EMPLOYEE_CODE} in {REAL_SLUG}": demo_employee_rows(),
        }
        user_ids = {str(pk) for rows in scopes.values() for pk in rows.get(User, ())}
        sessions = [
            s.pk for s in Session.objects.all() if s.get_decoded().get("_auth_user_id") in user_ids
        ]
        if sessions:
            scopes["login sessions"] = {Session: set(sessions)}

        for title, rows in scopes.items():
            self.stdout.write(f"[{title}]" + ("" if rows else " nothing found"))
            for model, pks in sorted(rows.items(), key=lambda item: item[0]._meta.db_table):
                ids = ", ".join(sorted(map(str, pks), key=lambda v: (len(v), v)))
                if len(pks) > 12 or model in (Company, Session):
                    ids = ""
                self.stdout.write(
                    f"  {model._meta.db_table}: {len(pks)}" + (f" (ids {ids})" if ids else "")
                )

        if options["apply"]:
            # Raw deletes: foreign keys are checked at commit, so a missed reference rolls
            # the whole cleanup back.
            for rows in scopes.values():
                for model, pks in rows.items():
                    queryset = model._base_manager.filter(pk__in=pks)
                    queryset._raw_delete(queryset.db)

        self.stdout.write("Applied." if options["apply"] else "Dry run (nothing written).")
