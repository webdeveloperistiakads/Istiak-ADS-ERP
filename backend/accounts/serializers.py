from zoneinfo import ZoneInfo

from django.conf import settings
from rest_framework import serializers

from accounts.security import password_problems
from accounts.twofactor import (
    backup_code_status,
    is_code_shape,
    normalize_code,
    two_factor_enabled,
)


def session_user(user, step: str) -> dict:
    """SessionUser DTO (docs/backend/api-contract.md).

    Employees add employeeId and "Role · Department".
    """
    body = {
        "username": user.username,
        "role": user.role,
        "fullName": user.full_name,
        "subtitle": "Admin",
        "avatarTone": user.avatar_tone,
        "firstLogin": user.must_change_password,
        "authStep": step,
        "twoFactorEnabled": two_factor_enabled(),
    }
    if user.role == "admin" and step == "done" and body["twoFactorEnabled"]:
        # Admins have no profile payload; their settings page reads their own set's expiry here.
        _, expires_at, expired = backup_code_status(user)
        if expires_at:
            zone = ZoneInfo(settings.BUSINESS_TIME_ZONE)
            body["backupCodesExpireAt"] = expires_at.astimezone(zone).isoformat(timespec="minutes")
            body["backupCodesExpired"] = expired
    employee = _employee_of(user)
    if employee is not None:
        body["employeeId"] = employee.employee_code
        body["subtitle"] = f"{employee.job_role.name} · {employee.department.name}"
    return body


def _employee_of(user):
    if user.role != "employee":
        return None
    from people.models import Employee

    return (
        Employee.all_companies.select_related("job_role", "department")
        .filter(user_id=user.pk, company_id=user.company_id)
        .first()
    )


class MyPasswordSerializer(serializers.Serializer):
    """me.execute changePassword: {"current", "next"}."""

    current = serializers.CharField(max_length=256, trim_whitespace=False)
    next = serializers.CharField(max_length=256, trim_whitespace=False)

    def validate(self, attrs):
        problems = password_problems(attrs["next"])
        if problems:
            raise serializers.ValidationError({"next": problems})
        if attrs["next"] == attrs["current"]:
            raise serializers.ValidationError(
                {"next": ["Choose a password different from the current one."]}
            )
        return attrs


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=80, trim_whitespace=True)
    password = serializers.CharField(max_length=256, trim_whitespace=False)
    remember = serializers.BooleanField(required=False, default=False)

    def validate_username(self, value: str) -> str:
        return value.lower()


class ChangePasswordSerializer(serializers.Serializer):
    newPassword = serializers.CharField(max_length=256, trim_whitespace=False)  # noqa: N815

    def validate_newPassword(self, value: str) -> str:  # noqa: N802
        problems = password_problems(value)
        if problems:
            raise serializers.ValidationError(problems)
        user = self.context["user"]
        if user.check_password(value):
            raise serializers.ValidationError("Choose a password different from the current one.")
        return value


class CodeSerializer(serializers.Serializer):
    """Six-digit TOTP, or (where allowed) a XXXX-XXXX backup code. Trimmed and uppercased."""

    code = serializers.CharField(max_length=32)
    trustDevice = serializers.BooleanField(required=False, default=False)  # noqa: N815

    def validate_code(self, value: str) -> str:
        code = normalize_code(value)
        if not is_code_shape(code, allow_backup=self.context.get("allow_backup", False)):
            raise serializers.ValidationError("Enter the code in the expected format.")
        return code


class ReauthSerializer(serializers.Serializer):
    currentPassword = serializers.CharField(max_length=256, trim_whitespace=False)  # noqa: N815
    code = serializers.CharField(max_length=32, required=False)  # required while 2FA is on
    purpose = serializers.ChoiceField(
        choices=["backup_codes", "authenticator_move", "credential_admin"]
    )

    def validate_code(self, value: str) -> str:
        code = normalize_code(value)
        if not is_code_shape(code, allow_backup=True):
            raise serializers.ValidationError("Enter the code in the expected format.")
        return code


class ResetRequestSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=80)

    def validate_username(self, value: str) -> str:
        return value.strip().lower()


class TemporaryPasswordSerializer(serializers.Serializer):
    temporaryPassword = serializers.CharField(max_length=256, trim_whitespace=False)  # noqa: N815
    reason = serializers.CharField(max_length=200)

    def validate_temporaryPassword(self, value: str) -> str:  # noqa: N802
        problems = password_problems(value)
        if problems:
            raise serializers.ValidationError(problems)
        return value


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=200)
