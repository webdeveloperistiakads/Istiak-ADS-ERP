"""Create the real company and its first admin login.

    $env:ADMIN_PASSWORD = '...' ; python manage.py create_admin --username jane.admin
    Remove-Item Env:ADMIN_PASSWORD

The password comes only from the ADMIN_PASSWORD environment variable or an interactive
prompt; it is never printed or logged. The admin is not forced to change it and has no
authenticator, so the first sign-in goes straight to authenticator setup.
"""

import datetime as dt
import getpass
import os
import re
import sys

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from accounts.security import password_problems
from core.models import Company, CompanySettings

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,79}$")  # matches users_username_grammar
PASSWORD_ENV = "ADMIN_PASSWORD"


class Command(BaseCommand):
    help = "Create the company (if missing) and one admin user; password from ADMIN_PASSWORD."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)
        parser.add_argument("--full-name", default="Istiak Ads Admin")
        parser.add_argument("--company-name", default="Istiak Ads")
        parser.add_argument("--company-slug", default="istiak-ads")

    def handle(self, *args, **options):
        username = options["username"].strip()
        if not USERNAME_RE.match(username):
            raise CommandError(
                "Usernames must be 2-80 characters of lowercase letters, digits, '.', '_' or '-', "
                "starting with a letter or digit (sign-in lowercases every username). "
                f"Try {username.lower()!r} if that fits."
            )
        if User.objects.filter(username=username).exists():
            raise CommandError(f"User {username!r} already exists; nothing changed.")

        password = self._password()
        if password_problems(password):
            # Never echo the password itself.
            self.stderr.write(
                "Warning: this password does not meet the in-app password rules; "
                "it is accepted here, but the change-password screen would refuse it."
            )

        with transaction.atomic():
            company, created = Company.objects.get_or_create(
                slug=options["company_slug"], defaults={"name": options["company_name"]}
            )
            CompanySettings.all_companies.get_or_create(
                company=company,
                defaults={"office_start": dt.time(10), "office_end": dt.time(19)},
            )
            User.objects.create_user(
                company=company,
                username=username,
                password=password,
                full_name=options["full_name"],
                role="admin",
                credential_ready=True,
                must_change_password=False,
                password_changed_at=timezone.now(),
            )
        verb = "Created" if created else "Using existing"
        self.stdout.write(f"{verb} company {company.name!r} ({company.slug}).")
        self.stdout.write(
            f"Created admin {username!r}. First sign-in: password, then authenticator setup."
        )

    def _password(self) -> str:
        password = os.environ.get(PASSWORD_ENV, "")
        if password:
            return password
        if not sys.stdin.isatty():
            raise CommandError(f"Set {PASSWORD_ENV} or run interactively to enter the password.")
        password = getpass.getpass("Admin password: ")
        if not password or password != getpass.getpass("Repeat password: "):
            raise CommandError("Passwords were empty or did not match.")
        return password
