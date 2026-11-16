from rest_framework import serializers

from accounts.security import password_problems


def session_user(user, step: str) -> dict:
    """SessionUser DTO (docs/api-contract.md). employeeId/job subtitle arrive with B3."""
    body = {
        "username": user.username,
        "role": user.role,
        "fullName": user.full_name,
        "subtitle": "Admin" if user.role == "admin" else "Employee",
        "avatarTone": user.avatar_tone,
        "firstLogin": user.must_change_password,
        "authStep": step,
    }
    return body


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
