"""Session + CSRF authentication with sign-in steps (docs/backend/backend-plan.md, B2)."""

from datetime import timedelta

from django.contrib.auth import logout
from django.utils import timezone
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import SAFE_METHODS

from accounts.models import AuthChallenge, AuthStep

CHALLENGE_KEY = "auth_challenge_id"
CHALLENGE_MINUTES = 10


def start_challenge(request, user, step: str) -> AuthChallenge:
    """Create the restricted sign-in state for this (already rotated) session."""
    challenge = AuthChallenge.all_companies.create(
        company_id=user.company_id,
        user=user,
        session_key=request.session.session_key or "",
        purpose="onboarding" if step == AuthStep.NEW_PASSWORD else "login",
        step=step,
        expires_at=timezone.now() + timedelta(minutes=CHALLENGE_MINUTES),
        completed_at=timezone.now() if step == AuthStep.DONE else None,
    )
    request.session[CHALLENGE_KEY] = challenge.pk
    return challenge


def advance_challenge(request, challenge: AuthChallenge, step: str) -> None:
    """Move to the next step; rotate the session key on every completed step."""
    request.session.cycle_key()
    challenge.step = step
    challenge.session_key = request.session.session_key or ""
    now = timezone.now()
    if step == AuthStep.DONE:
        challenge.completed_at = now
    else:
        challenge.expires_at = now + timedelta(minutes=CHALLENGE_MINUTES)
    challenge.save()


def end_session(request) -> None:
    challenge_id = request.session.get(CHALLENGE_KEY)
    if challenge_id:
        AuthChallenge.all_companies.filter(pk=challenge_id, revoked_at__isnull=True).update(
            revoked_at=timezone.now()
        )
    logout(request)


def load_challenge(request):
    """The live challenge for the Django session's user, or None (expired ones end the session)."""
    user = request.user
    if not user.is_authenticated:
        return None
    challenge = (
        AuthChallenge.all_companies.filter(
            pk=request.session.get(CHALLENGE_KEY), user=user, revoked_at__isnull=True
        )
        .select_related("user__company")
        .first()
    )
    if challenge is None:
        return None
    if challenge.step != AuthStep.DONE and challenge.expires_at <= timezone.now():
        end_session(request)
        return None
    return challenge


class StepSessionAuthentication(SessionAuthentication):
    """Session cookie auth. CSRF is enforced on every unsafe request, signed in or not
    (DRF's own SessionAuthentication skips it for anonymous requests such as login)."""

    def authenticate(self, request):
        if request.method not in SAFE_METHODS:
            self.enforce_csrf(request)
        django_request = request._request
        challenge = load_challenge(django_request)
        if challenge is None:
            return None
        user = challenge.user
        if not user.is_active or not user.company.is_active:
            end_session(django_request)
            raise PermissionDenied()
        return (user, challenge)

    def authenticate_header(self, request):
        return "Session"
