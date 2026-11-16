"""Custom user model (table `users`). Login endpoints arrive in B2."""

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower

from core.models import TenantModel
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
    """Unscoped manager. Only the username login lookup may use it (docs/backend-plan.md)."""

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
