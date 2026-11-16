"""Local demo data matching the frontend demo logins (frontend/.../mock/data/demo-accounts.ts).

Development only: the command refuses to run unless DEBUG is on. These are public, fake
credentials; production companies are created with `bootstrap_company` (planned) instead.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts import twofactor
from accounts.models import AuthChallenge, AuthLockout, User
from core.models import Company

DEMO_COMPANY = {"slug": "istiak-ads-demo", "name": "Istiak Ads (Demo)"}

DEMO_USERS = [
    {
        "username": "sadia.karim",
        "password": "Glass@Sky7",
        "full_name": "Sadia Karim",
        "role": "admin",
        "avatar_tone": "lavender",
        "onboarded": True,
        # Public demo secret (dev only). Add it to Google Authenticator from the printed link.
        "totp_secret": "LAOQIEEV7CBLUYFANHGY3ZIM3UR6R63Y",
    },
    {
        "username": "rahim.uddin",
        "password": "Ember@Field9",
        "full_name": "Rahim Uddin",
        "role": "employee",
        "avatar_tone": "sky",
        "onboarded": True,
        "totp_secret": "NV5FSWL4JH7PV5VFBJW3CSQFTRXXAYUT",
    },
    {
        # First login: must set a new password and enrol 2FA (flow arrives in B2).
        "username": "ayesha.siddika",
        "password": "Willow@Tide3",
        "full_name": "Ayesha Siddika",
        "role": "employee",
        "avatar_tone": "mint",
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

        self.stdout.write(self.style.SUCCESS(f"Demo company '{company.name}' is ready."))
