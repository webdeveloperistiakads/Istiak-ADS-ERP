"""Auth endpoints (B2b): 2FA setup/verify, backup codes, reauthentication, recovery, admin."""

import io
import uuid
from datetime import timedelta

import segno
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts import twofactor
from accounts.authentication import advance_challenge
from accounts.models import (
    AuthChallenge,
    AuthStep,
    LoginAttempt,
    PasswordResetRequest,
    TotpCredential,
    TwoFactorReset,
    User,
)
from accounts.security import (
    IP_LIMIT_PER_MINUTE,
    check_and_count,
    client_ip,
    ip_attempts_last_minute,
    keyed_hash,
    record_attempt,
)
from accounts.serializers import (
    CodeSerializer,
    ReasonSerializer,
    ReauthSerializer,
    ResetRequestSerializer,
    TemporaryPasswordSerializer,
    session_user,
)
from core.access import (
    IsAdmin,
    IsEmployee,
    IsFullyAuthenticated,
    get_scoped_or_404,
    in_auth_step,
)
from core.audit import record_audit
from core.errors import ContractError

REAUTH_MINUTES = 5
RESET_IP_PER_HOUR = 10
RESET_ID_PER_HOUR = 3


def _no_store(response):
    response["Cache-Control"] = "no-store"
    return response


def _guarded(
    request, user, stage: str, check, *, attempt_stage: str | None = None, error_code=None
) -> None:
    """Run a code/password check under the plan's 10/min/IP cap and the durable
    5-failure, 15-minute lock for (user, stage)."""
    ip_hmac = keyed_hash(f"ip:{client_ip(request)}")
    if ip_attempts_last_minute(ip_hmac) >= IP_LIMIT_PER_MINUTE:
        raise Throttled(wait=60)
    identifier_hmac = keyed_hash(f"{stage}:{user.pk}")
    state, ok_user = check_and_count(
        identifier_hmac, stage, succeeded_fn=lambda: (bool(check()), user)
    )
    record_attempt(
        request=request,
        user=user,
        identifier_hmac=identifier_hmac,
        ip_hmac=ip_hmac,
        stage=attempt_stage or stage,
        succeeded=ok_user is not None,
    )
    if state.locked:
        raise ContractError(
            423,
            "locked",
            details={"lockedMinutes": state.locked_minutes},
            headers={"Retry-After": str(state.locked_minutes * 60)},
        )
    if ok_user is None:
        code = error_code() if error_code else "invalid_code"
        raise ContractError(422, code, details={"attemptsLeft": state.attempts_left})


def _require_reauth(request, purpose: str) -> None:
    """403 unless this session holds a live step-up grant for `purpose` (checked before lookup)."""
    challenge = request.auth
    live = challenge.reauth_expires_at and challenge.reauth_expires_at > timezone.now()
    if challenge.reauth_purpose != purpose or not live:
        raise ContractError(403, "forbidden", message="Confirm your password and code to continue.")


def _require_two_factor_on() -> None:
    """Authenticator and backup-code actions are closed while 2-step sign-in is turned off."""
    if not twofactor.two_factor_enabled():
        raise ContractError(409, "conflict", message="2-step verification is turned off.")


def _lock_for_new_codes(request) -> None:
    """Call inside a transaction, before issuing a set.

    Waits for any other change to this user's codes, then re-reads the sign-in: an admin reset
    or a concurrent request may have revoked it, or spent its grant, in the meantime.
    """
    twofactor.lock_backup_codes(request.user)
    request.auth.refresh_from_db()
    if request.auth.revoked_at is not None:
        raise ContractError(401, "unauthenticated")


def _use_reauth(request) -> None:
    """The grant is one-use: spend it once the protected action succeeds."""
    challenge = request.auth
    challenge.reauth_purpose = ""
    challenge.reauth_expires_at = None
    challenge.save(update_fields=["reauth_purpose", "reauth_expires_at", "updated_at"])


# --- onboarding: authenticator setup and backup codes -------------------------------------


class TwoFactorSetupView(APIView):
    permission_classes = [in_auth_step(AuthStep.TWO_FACTOR_SETUP)]

    def get(self, request):
        secret = twofactor.pending_secret(request.user)
        body = {
            "setupKey": twofactor.group_key(secret),
            "otpauthUri": twofactor.otpauth_uri(request.user, secret),
        }
        return _no_store(Response(body))


class TwoFactorQrView(APIView):
    """The setup URI as a scannable SVG QR, generated locally with segno."""

    permission_classes = [in_auth_step(AuthStep.TWO_FACTOR_SETUP)]

    def get(self, request):
        secret = twofactor.pending_secret(request.user)
        buffer = io.BytesIO()
        qr = segno.make(twofactor.otpauth_uri(request.user, secret), error="m")
        qr.save(buffer, kind="svg", scale=5, border=2)
        return _no_store(HttpResponse(buffer.getvalue(), content_type="image/svg+xml"))


class TwoFactorConfirmView(APIView):
    """Setup accepts a TOTP from the new authenticator only, never a backup code."""

    permission_classes = [in_auth_step(AuthStep.TWO_FACTOR_SETUP)]

    def post(self, request):
        data = CodeSerializer(data=request.data, context={"allow_backup": False})
        data.is_valid(raise_exception=True)
        code = data.validated_data["code"]
        user = request.user
        moving = twofactor.has_confirmed_totp(user)  # authenticator move, not first setup
        _guarded(request, user, "setup", lambda: twofactor.confirm_setup(user, code))
        if moving:
            with transaction.atomic():
                AuthChallenge.all_companies.filter(user=user, revoked_at__isnull=True).exclude(
                    pk=request.auth.pk
                ).update(revoked_at=timezone.now())
                record_audit(
                    request,
                    action="credentials.authenticator_moved",
                    subject_type="user",
                    subject_public_id=user.username,
                )
        with transaction.atomic():
            _lock_for_new_codes(request)
            codes = twofactor.issue_backup_codes(user)
            advance_challenge(request._request, request.auth, AuthStep.BACKUP_CODES)
            twofactor.stash_display(request._request.session, codes)
        return Response(session_user(user, AuthStep.BACKUP_CODES))


class BackupCodesView(APIView):
    """One-time display of the codes issued at setup/reissue. A second GET gets 409."""

    permission_classes = [in_auth_step(AuthStep.BACKUP_CODES)]

    def get(self, request):
        codes = twofactor.pop_display(request._request.session)
        if codes is None:
            raise ContractError(
                409,
                "conflict",
                message="Backup codes were already shown. "
                "Confirm with your authenticator to get a new set.",
            )
        return _no_store(Response(codes))


class BackupCodesReissueView(APIView):
    """Lost the one-time display: prove the new authenticator, get a fresh set of eight."""

    permission_classes = [in_auth_step(AuthStep.BACKUP_CODES)]

    def post(self, request):
        data = CodeSerializer(data=request.data, context={"allow_backup": False})
        data.is_valid(raise_exception=True)
        code = data.validated_data["code"]
        user = request.user
        _guarded(
            request, user, "verify", lambda: twofactor.verify_totp(user, code), attempt_stage="totp"
        )
        with transaction.atomic():
            _lock_for_new_codes(request)
            codes = twofactor.issue_backup_codes(user)
            twofactor.stash_display(request._request.session, codes)
        return Response(status=204)


class FinishOnboardingView(APIView):
    permission_classes = [in_auth_step(AuthStep.BACKUP_CODES)]

    def post(self, request):
        if twofactor.DISPLAY_KEY in request._request.session:
            raise ContractError(409, "conflict", message="Show and save your backup codes first.")
        user = request.user
        with transaction.atomic():
            user.credential_ready = True
            if user.onboarding_completed_at is None:
                user.onboarding_completed_at = timezone.now()
            user.save(update_fields=["credential_ready", "onboarding_completed_at", "updated_at"])
            advance_challenge(request._request, request.auth, AuthStep.DONE)
        return Response(session_user(user, AuthStep.DONE))


# --- later sign-ins and step-up -------------------------------------------------------------


class VerifyView(APIView):
    """TOTP or a backup code. `trustDevice` is accepted but never skips this step."""

    permission_classes = [in_auth_step(AuthStep.VERIFY)]

    def post(self, request):
        data = CodeSerializer(data=request.data, context={"allow_backup": True})
        data.is_valid(raise_exception=True)
        code = data.validated_data["code"]
        user = request.user
        _guarded(
            request,
            user,
            "verify",
            lambda: twofactor.verify_second_factor(request, code, context="sign_in"),
            attempt_stage="totp" if twofactor.TOTP_RE.match(code) else "backup",
        )
        advance_challenge(request._request, request.auth, AuthStep.DONE)
        return Response(session_user(user, AuthStep.DONE))


class ReauthenticateView(APIView):
    """Password + TOTP/backup code gives a 5-minute, one-use grant for one purpose.

    With 2-step sign-in turned off, the password alone is enough.
    """

    def post(self, request):
        data = ReauthSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user, values = request.user, data.validated_data
        need_code = twofactor.two_factor_enabled()
        if need_code and not values.get("code"):
            raise ValidationError({"code": ["This field is required."]})
        failed = {"password": False}

        def check() -> bool:
            if not user.check_password(values["currentPassword"]):
                failed["password"] = True
                return False
            return not need_code or twofactor.verify_second_factor(
                request, values["code"], context=f"reauth:{values['purpose']}"
            )

        _guarded(
            request,
            user,
            "reauth",
            check,
            error_code=lambda: "invalid_credentials" if failed["password"] else "invalid_code",
        )
        challenge = request.auth
        challenge.reauth_purpose = values["purpose"]
        challenge.reauth_expires_at = timezone.now() + timedelta(minutes=REAUTH_MINUTES)
        challenge.save(update_fields=["reauth_purpose", "reauth_expires_at", "updated_at"])
        return Response(status=204)


class RegenerateBackupCodesView(APIView):
    """me.execute regenerateBackupCodes. Needs a "backup_codes" reauth grant.

    Returns MyCommandResult: {"data": MyData, "backupCodes": [...]}, codes shown exactly once.
    """

    permission_classes = [IsEmployee]

    def post(self, request):
        _require_two_factor_on()
        _require_reauth(request, "backup_codes")
        from dashboards.services import my_data

        # Build the response before the commit: any failure leaves the old set (and the grant)
        # in place instead of replacing codes the user never sees.
        with transaction.atomic():
            _lock_for_new_codes(request)
            _require_reauth(request, "backup_codes")
            codes = twofactor.issue_backup_codes(request.user)
            _use_reauth(request)
            data = my_data(request.user)
        return _no_store(Response({"data": data, "backupCodes": codes}))


class AuthenticatorMoveView(APIView):
    """me.execute moveAuthenticator (admins and employees).

    Body `{"code": "XXXX-XXXX"}`: a backup code of the current set (no password).
    Body `{}` still works with an "authenticator_move" reauth grant.

    Starts controlled re-provisioning. The current challenge enters the two-factor setup step
    so the existing setup/QR/confirm/backup endpoints finish the move; the old secret stays
    live until a new TOTP is proven. Cancelling or expiring changes nothing.
    """

    permission_classes = [IsFullyAuthenticated]

    def post(self, request):
        _require_two_factor_on()
        user = request.user
        by_backup = "code" in request.data
        if by_backup:
            data = CodeSerializer(data=request.data, context={"allow_backup": True})
            data.is_valid(raise_exception=True)
            code = data.validated_data["code"]
            if not twofactor.BACKUP_RE.match(code):
                raise ContractError(422, "validation", message="Enter one of your backup codes.")
            if not twofactor.has_confirmed_totp(user):
                raise ContractError(422, "validation", message="Authenticator is not enabled.")
            _guarded(
                request,
                user,
                "verify",
                lambda: twofactor.use_backup_code(request, code, context="authenticator_move"),
                attempt_stage="backup",
            )
        else:
            _require_reauth(request, "authenticator_move")
        with transaction.atomic():
            if twofactor.begin_reprovisioning(user) is None:
                raise ContractError(422, "validation", message="Authenticator is not enabled.")
            advance_challenge(request._request, request.auth, AuthStep.TWO_FACTOR_SETUP)
            if not by_backup:
                _use_reauth(request)
            record_audit(
                request,
                action="credentials.authenticator_move_started",
                subject_type="user",
                subject_public_id=user.username,
                metadata={"method": "backup_code" if by_backup else "reauth"},
            )
        if user.role == "admin":
            from dashboards.services import admin_data

            return _no_store(Response({"data": admin_data()}))
        from dashboards.services import my_data

        return _no_store(Response({"data": my_data(user)}))


# --- recovery ------------------------------------------------------------------------------


class PasswordResetRequestView(APIView):
    """Forgot password: always 204 with the same body; a row only for a known active user.

    Credential handoff stays in person: an admin later sets a temporary password.
    """

    permission_classes = [AllowAny]

    def post(self, request):
        data = ResetRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        username = data.validated_data["username"]
        ip_hmac = keyed_hash(f"ip:{client_ip(request)}")
        identifier_hmac = keyed_hash(f"reset:{username}")
        recent = LoginAttempt.objects.filter(
            stage="reset", occurred_at__gte=timezone.now() - timedelta(hours=1)
        )
        if recent.filter(ip_hmac=ip_hmac).count() >= RESET_IP_PER_HOUR:
            raise Throttled(wait=3600)
        over_limit = recent.filter(identifier_hmac=identifier_hmac).count() >= RESET_ID_PER_HOUR
        user = User.objects.filter(username=username, is_active=True).first()
        record_attempt(
            request=request,
            user=user,
            identifier_hmac=identifier_hmac,
            ip_hmac=ip_hmac,
            stage="reset",
            succeeded=True,
        )
        if user is not None and not over_limit:
            PasswordResetRequest.all_companies.get_or_create(
                company_id=user.company_id,
                user=user,
                status="pending",
                defaults={"public_id": uuid.uuid4().hex, "requested_at": timezone.now()},
            )
        return Response(status=204)


# --- admin credential actions ---------------------------------------------------------------


def _revoke_sign_ins(user) -> None:
    AuthChallenge.all_companies.filter(user=user, revoked_at__isnull=True).update(
        revoked_at=timezone.now()
    )


def _target_user(employee_id: str) -> User:
    """The login behind an employee ID (IA-1024) in the admin's own company, else 404."""
    from people.models import Employee

    employee = get_scoped_or_404(Employee.objects.select_related("user"), employee_code=employee_id)
    return employee.user


class AdminTemporaryPasswordView(APIView):
    """Set an in-person temporary password; the user must change it at next sign-in."""

    permission_classes = [IsAdmin]

    def post(self, request, employee_id):
        _require_reauth(request, "credential_admin")
        target = _target_user(employee_id)
        data = TemporaryPasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            target.set_password(data.validated_data["temporaryPassword"])
            target.must_change_password = True
            target.credential_ready = True
            target.save()
            TotpCredential.all_companies.filter(user=target).update(
                pending_secret_encrypted="", pending_expires_at=None
            )
            _revoke_sign_ins(target)
            PasswordResetRequest.all_companies.filter(user=target, status="pending").update(
                status="handled", handled_by=request.user, handled_at=timezone.now()
            )
            record_audit(
                request,
                action="credentials.temporary_password_set",
                subject_type="employee",
                subject_public_id=employee_id,
                metadata={"reason": data.validated_data["reason"]},
            )
            _use_reauth(request)
        return Response(status=204)


class AdminResetTwoFactorView(APIView):
    """admin.execute reset2fa: remove TOTP and backup codes, sign the user out everywhere.

    Needs a "credential_admin" reauth grant. Returns AdminData after the transaction.
    """

    permission_classes = [IsAdmin]

    def post(self, request, employee_id):
        _require_reauth(request, "credential_admin")
        target = _target_user(employee_id)
        data = ReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        reason = data.validated_data["reason"]
        with transaction.atomic():
            had_totp = twofactor.has_confirmed_totp(target)
            twofactor.invalidate_backup_codes(target)  # first: it locks the user row
            twofactor.remove_totp(target)
            _revoke_sign_ins(target)
            reset = TwoFactorReset.all_companies.create(
                company_id=target.company_id,
                public_id=uuid.uuid4().hex,
                user=target,
                reset_by=request.user,
                reason=reason,
                reset_at=timezone.now(),
            )
            record_audit(
                request,
                action="credentials.two_factor_reset",
                subject_type="employee",
                subject_public_id=employee_id,
                metadata={"reason": reason, "resetId": reset.public_id, "hadTotp": had_totp},
            )
            _use_reauth(request)
        from dashboards.services import admin_data

        return Response(admin_data())
