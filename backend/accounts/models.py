"""Accounts: users, sign-in challenges, lockouts, 2FA and recovery.

See docs/backend/backend-plan.md, B2.
"""

import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower

from core.models import AppendOnlyTenantModel, PublicIdMixin, TenantModel
from core.tenancy import TenantManager


class Role(models.TextChoices):
    ADMIN = "admin"
    EMPLOYEE = "employee"


class AvatarTone(models.TextChoices):
    SKY = "sky"
    LAVENDER = "lavender"
    MINT = "mint"
    PEACH = "peach"
    PINK = "pink"
    SLATE = "slate"
    GOLD = "gold"


class UserManager(BaseUserManager):
    """Unscoped manager. Only the username login lookup may use it.

    See docs/backend/backend-plan.md.
    """

    def get_by_natural_key(self, username):
        return self.get(username=self.normalize_username(username))

    @staticmethod
    def normalize_username(username: str) -> str:
        return (username or "").strip().lower()

    def create_user(self, *, company, username, password, full_name, role, **extra):
        user = self.model(
            company=company,
            username=self.normalize_username(username),
            full_name=full_name,
            role=role,
            **extra,
        )
        user.set_password(password)
        user.save(using=self._db)
        return user


class User(AbstractBaseUser, TenantModel):
    username = models.CharField(max_length=80, unique=True)
    full_name = models.CharField(max_length=80)
    role = models.CharField(max_length=16, choices=Role.choices)
    avatar_tone = models.CharField(max_length=16, choices=AvatarTone.choices, default="sky")
    is_active = models.BooleanField(default=True)
    credential_ready = models.BooleanField(default=False)
    must_change_password = models.BooleanField(default=True)
    password_changed_at = models.DateTimeField(null=True, blank=True)
    onboarding_completed_at = models.DateTimeField(null=True, blank=True)

    # Django auth needs an unscoped default manager; business code uses `User.scoped`.
    objects = UserManager()
    scoped = TenantManager()

    USERNAME_FIELD = "username"
    REQUIRED_FIELDS = ["full_name", "role"]

    class Meta:
        db_table = "users"
        base_manager_name = "objects"
        constraints = [
            models.UniqueConstraint(Lower("username"), name="users_username_lower_uq"),
            models.UniqueConstraint(fields=["company", "id"], name="users_company_id_uq"),
            models.CheckConstraint(condition=Q(role__in=Role.values), name="users_role_valid"),
            models.CheckConstraint(
                condition=Q(avatar_tone__in=AvatarTone.values), name="users_avatar_tone_valid"
            ),
            models.CheckConstraint(
                condition=Q(username__regex=r"^[a-z0-9][a-z0-9._-]{1,79}$"),
                name="users_username_grammar",
            ),
        ]
        indexes = [models.Index(fields=["company", "role", "is_active"])]

    def __str__(self) -> str:
        return self.username


class AuthStep(models.TextChoices):
    NEW_PASSWORD = "new_password"
    TWO_FACTOR_SETUP = "two_factor_setup"
    BACKUP_CODES = "backup_codes"
    VERIFY = "verify"
    DONE = "done"


class AuthChallenge(TenantModel):
    """Sign-in state for one browser session (table `auth_challenges`).

    Password login creates a restricted challenge; business data needs step "done".
    Unfinished steps expire after 10 minutes.
    """

    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    session_key = models.CharField(max_length=255)
    purpose = models.CharField(
        max_length=32, choices=[("login", "login"), ("onboarding", "onboarding")]
    )
    step = models.CharField(max_length=32, choices=AuthStep.choices)
    expires_at = models.DateTimeField()
    completed_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    reauth_purpose = models.CharField(max_length=32, blank=True, default="")
    reauth_expires_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "auth_challenges"
        constraints = [
            models.CheckConstraint(
                condition=Q(step__in=AuthStep.values), name="auth_challenges_step_valid"
            ),
            models.CheckConstraint(
                condition=Q(purpose__in=["login", "onboarding"]),
                name="auth_challenges_purpose_valid",
            ),
        ]
        indexes = [models.Index(fields=["expires_at"]), models.Index(fields=["company", "user"])]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.step}"


class LoginAttempt(models.Model):
    """Append-only attempt log (table `login_attempts`). No raw username, password or IP."""

    company = models.ForeignKey(
        "core.Company",
        on_delete=models.PROTECT,
        db_column="company_id",
        null=True,
        blank=True,
        related_name="+",
    )
    user = models.ForeignKey(
        User, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    identifier_hmac = models.CharField(max_length=64)
    ip_hmac = models.CharField(max_length=64)
    stage = models.CharField(max_length=16)
    succeeded = models.BooleanField()
    request_id = models.UUIDField(null=True, blank=True)
    occurred_at = models.DateTimeField()

    class Meta:
        db_table = "login_attempts"
        indexes = [
            models.Index(fields=["identifier_hmac", "occurred_at"]),
            models.Index(fields=["ip_hmac", "occurred_at"]),
            models.Index(fields=["company", "user", "occurred_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.stage}:{self.succeeded}"


class AuthLockout(models.Model):
    """Durable failure counter per identifier and stage (table `auth_lockouts`)."""

    company = models.ForeignKey(
        "core.Company",
        on_delete=models.PROTECT,
        db_column="company_id",
        null=True,
        blank=True,
        related_name="+",
    )
    user = models.ForeignKey(
        User, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    identifier_hmac = models.CharField(max_length=64)
    stage = models.CharField(max_length=16)
    failed_count = models.SmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "auth_lockouts"
        constraints = [
            models.UniqueConstraint(
                fields=["identifier_hmac", "stage"], name="auth_lockouts_identifier_stage_uq"
            ),
            models.CheckConstraint(
                condition=Q(failed_count__gte=0), name="auth_lockouts_failed_count"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.stage}:{self.failed_count}"


class TotpCredential(TenantModel):
    """Google Authenticator secret per user (table `totp_credentials`), Fernet-encrypted."""

    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    secret_encrypted = models.TextField(blank=True, default="")
    pending_secret_encrypted = models.TextField(blank=True, default="")
    pending_expires_at = models.DateTimeField(null=True, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    last_used_step = models.BigIntegerField(null=True, blank=True)
    version = models.IntegerField(default=1)

    class Meta:
        db_table = "totp_credentials"
        constraints = [
            models.UniqueConstraint(fields=["company", "user"], name="totp_credentials_user_uq")
        ]

    def __str__(self) -> str:
        return f"totp:{self.user_id}"


class BackupCodeGeneration(TenantModel):
    """One issued set of eight codes (table `backup_code_generations`). No raw codes stored."""

    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    generation_uuid = models.UUIDField(default=uuid.uuid4)
    issued_at = models.DateTimeField()
    invalidated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "backup_code_generations"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "generation_uuid"], name="backup_code_generations_uuid_uq"
            )
        ]
        indexes = [models.Index(fields=["company", "user", "issued_at"])]

    def __str__(self) -> str:
        return str(self.generation_uuid)


class BackupCode(TenantModel):
    """One hashed backup code (table `backup_codes`), reusable until its set expires.

    `used_at` is only set on codes consumed while backup codes were one-use; they stay dead.
    """

    generation = models.ForeignKey(
        BackupCodeGeneration, on_delete=models.PROTECT, related_name="codes"
    )
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    position = models.SmallIntegerField()
    code_hash = models.CharField(max_length=255)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "backup_codes"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "generation", "position"], name="backup_codes_position_uq"
            ),
            models.CheckConstraint(
                condition=Q(position__gte=1, position__lte=8), name="backup_codes_position_range"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.generation_id}:{self.position}"


class TwoFactorReset(AppendOnlyTenantModel, PublicIdMixin):
    """Admin 2FA reset record (table `two_factor_resets`). employee_id link arrives with B3."""

    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    reset_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    reason = models.CharField(max_length=200)
    reset_at = models.DateTimeField()

    class Meta:
        db_table = "two_factor_resets"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="two_factor_resets_public_id_uq"
            )
        ]
        indexes = [models.Index(fields=["company", "user", "reset_at"])]

    def __str__(self) -> str:
        return self.public_id


class PasswordResetRequest(TenantModel, PublicIdMixin):
    """Forgot-password request for a known user (table `password_reset_requests`)."""

    user = models.ForeignKey(
        User, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    requested_at = models.DateTimeField()
    status = models.CharField(
        max_length=16, choices=[("pending", "pending"), ("handled", "handled")], default="pending"
    )
    handled_by = models.ForeignKey(
        User, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    handled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "password_reset_requests"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="password_reset_requests_public_id_uq"
            ),
            models.CheckConstraint(
                condition=Q(status__in=["pending", "handled"]),
                name="password_reset_requests_status_valid",
            ),
        ]
        indexes = [models.Index(fields=["company", "status", "requested_at"])]

    def __str__(self) -> str:
        return self.public_id
