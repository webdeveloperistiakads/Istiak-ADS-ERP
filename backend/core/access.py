"""Access rules shared by every API view (contract order: 401 -> 403 -> 404 -> 422).

- 401 `unauthenticated`: signed out, or sign-in not finished (authStep != "done").
- 403 `forbidden`: wrong role (checked in has_permission, before any lookup) or disabled
  account/company (raised by the authentication class).
- 404 `not_found`: missing row, another company's row, or another owner's row (same response).

`request.auth` is the session's AuthChallenge (set by accounts.authentication).
"""

from django.db import models
from rest_framework.exceptions import NotAuthenticated, NotFound
from rest_framework.permissions import SAFE_METHODS, BasePermission

from core.errors import ContractError
from core.tenancy import require_company_id

DONE = "done"


def auth_step(request) -> str | None:
    challenge = getattr(request, "auth", None)
    return getattr(challenge, "step", None)


class IsFullyAuthenticated(BasePermission):
    """Default for every business view: signed in and every sign-in step completed."""

    def has_permission(self, request, view) -> bool:
        if request.user is None or auth_step(request) != DONE:
            raise NotAuthenticated()
        return True


class IsAdmin(IsFullyAuthenticated):
    def has_permission(self, request, view) -> bool:
        return super().has_permission(request, view) and request.user.role == "admin"


class IsEmployee(IsFullyAuthenticated):
    """Employee only. While the caller's break runs, every write is 409 unless the view opts out."""

    def has_permission(self, request, view) -> bool:
        if not (super().has_permission(request, view) and request.user.role == "employee"):
            return False
        if request.method not in SAFE_METHODS and not getattr(view, "allowed_on_break", False):
            from attendance.models import BreakEntry

            if BreakEntry.objects.filter(
                employee__user=request.user, ended_at__isnull=True
            ).exists():
                raise ContractError(409, "conflict", message="Stop your break before saving.")
        return True


class IsSignedInAnyStep(BasePermission):
    """For /auth/me and /auth/logout: any live sign-in session, finished or not."""

    def has_permission(self, request, view) -> bool:
        if request.user is None or auth_step(request) is None:
            raise NotAuthenticated()
        return True


def in_auth_step(step: str) -> type[BasePermission]:
    """Permission for an auth-step endpoint: only that exact step; anything else is 401."""

    class InAuthStep(BasePermission):
        def has_permission(self, request, view) -> bool:
            if request.user is None or auth_step(request) != step:
                raise NotAuthenticated()
            return True

    InAuthStep.__name__ = f"InAuthStep_{step}"
    return InAuthStep


def _as_queryset(queryset_or_model):
    if isinstance(queryset_or_model, type) and issubclass(queryset_or_model, models.Model):
        return queryset_or_model.objects.all()
    return queryset_or_model


def get_scoped_or_404(queryset_or_model, **lookup):
    """One row of the current company, or 404 (missing and foreign rows look the same)."""
    queryset = _as_queryset(queryset_or_model)
    try:
        return queryset.get(company_id=require_company_id(), **lookup)
    except queryset.model.DoesNotExist as exc:
        raise NotFound() from exc


def get_owned_or_404(request, queryset_or_model, *, owner_field: str = "user", **lookup):
    """Like get_scoped_or_404, but an employee only reaches rows they own.

    Admins see any row of their company. Another person's row gives the same 404 as a
    missing one, so an employee cannot probe which IDs exist.
    """
    queryset = _as_queryset(queryset_or_model)
    if request.user.role != "admin":
        queryset = queryset.filter(**{owner_field: request.user})
    return get_scoped_or_404(queryset, **lookup)
