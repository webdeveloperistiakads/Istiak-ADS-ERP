"""Auth endpoints: login, logout, me, first-login password change (B2a)."""

from django.contrib.auth import login, update_session_auth_hash
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.authentication import advance_challenge, end_session, start_challenge
from accounts.models import AuthChallenge, AuthStep, User
from accounts.security import (
    IP_LIMIT_PER_MINUTE,
    burn_password_check,
    check_and_count,
    client_ip,
    ip_attempts_last_minute,
    keyed_hash,
    record_attempt,
)
from accounts.serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    MyPasswordSerializer,
    session_user,
)
from accounts.twofactor import step_after_password
from core.access import IsEmployee, IsSignedInAnyStep, in_auth_step
from core.audit import record_audit
from core.errors import ContractError


class MeView(APIView):
    permission_classes = [IsSignedInAnyStep]

    def get(self, request):
        return Response(session_user(request.user, request.auth.step))


class LoginView(APIView):
    """Password step only. Success never means "done": it starts a restricted challenge."""

    permission_classes = [AllowAny]

    def post(self, request):
        data = LoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        username = data.validated_data["username"]
        password = data.validated_data["password"]

        ip_hmac = keyed_hash(f"ip:{client_ip(request)}")
        if ip_attempts_last_minute(ip_hmac) >= IP_LIMIT_PER_MINUTE:
            raise Throttled(wait=60)
        identifier_hmac = keyed_hash(f"username:{username}")

        def credentials_ok():
            user = User.objects.select_related("company").filter(username=username).first()
            if user is None:
                burn_password_check(password)
                return False, None
            ok = (
                user.check_password(password)
                and user.is_active
                and user.credential_ready
                and user.company.is_active
            )
            return ok, user

        state, user = check_and_count(identifier_hmac, "password", succeeded_fn=credentials_ok)
        record_attempt(
            request=request,
            user=user,
            identifier_hmac=identifier_hmac,
            ip_hmac=ip_hmac,
            stage="password",
            succeeded=user is not None,
        )
        if state.locked:
            raise ContractError(
                423,
                "locked",
                details={"lockedMinutes": state.locked_minutes},
                headers={"Retry-After": str(state.locked_minutes * 60)},
            )
        if user is None:
            raise ContractError(
                422, "invalid_credentials", details={"attemptsLeft": state.attempts_left}
            )

        login(request._request, user)  # rotates the session key and CSRF token
        step = step_after_password(user)
        start_challenge(request._request, user, step)
        User.objects.filter(pk=user.pk).update(last_login=timezone.now())
        return Response(session_user(user, step))


class LogoutView(APIView):
    permission_classes = [IsSignedInAnyStep]

    def post(self, request):
        end_session(request._request)
        return Response(status=204)


class ChangePasswordView(APIView):
    """First-login step: replace the admin-set temporary password, then 2FA setup or verify."""

    permission_classes = [in_auth_step(AuthStep.NEW_PASSWORD)]

    def post(self, request):
        user = request.user
        data = ChangePasswordSerializer(data=request.data, context={"user": user})
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            user.set_password(data.validated_data["newPassword"])
            user.must_change_password = False
            user.password_changed_at = timezone.now()
            step = step_after_password(user)
            if step == AuthStep.DONE and user.onboarding_completed_at is None:
                user.onboarding_completed_at = timezone.now()  # 2-step sign-in is off
            user.save()
            update_session_auth_hash(request._request, user)  # keep this session signed in
            advance_challenge(request._request, request.auth, step)
        return Response(session_user(user, step))


class MyPasswordView(APIView):
    """me.execute changePassword: current password required; other sign-ins are revoked.

    Returns MyCommandResult ({"data": MyData}).
    """

    permission_classes = [IsEmployee]

    def post(self, request):
        data = MyPasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = request.user
        identifier_hmac = keyed_hash(f"current_password:{user.pk}")
        state, ok_user = check_and_count(
            identifier_hmac,
            "reauth",
            succeeded_fn=lambda: (user.check_password(data.validated_data["current"]), user),
        )
        if state.locked:
            raise ContractError(
                423,
                "locked",
                details={"lockedMinutes": state.locked_minutes},
                headers={"Retry-After": str(state.locked_minutes * 60)},
            )
        if ok_user is None:
            raise ContractError(
                422, "invalid_credentials", details={"attemptsLeft": state.attempts_left}
            )
        with transaction.atomic():
            user.set_password(data.validated_data["next"])
            user.password_changed_at = timezone.now()
            user.save(update_fields=["password", "password_changed_at", "updated_at"])
            AuthChallenge.all_companies.filter(user=user, revoked_at__isnull=True).exclude(
                pk=request.auth.pk
            ).update(revoked_at=timezone.now())
            update_session_auth_hash(request._request, user)
            record_audit(
                request,
                action="credentials.password_changed",
                subject_type="user",
                subject_public_id=user.username,
            )
        from dashboards.services import my_data

        return Response({"data": my_data(user)})
