"""Access helpers shared by every app (contract: 401 -> 403 -> 404 -> 422)."""

from django.db import models
from rest_framework.exceptions import NotFound
from rest_framework.permissions import BasePermission

from core.tenancy import require_company_id


def get_scoped_or_404(queryset_or_model, **lookup):
    """Fetch one row of the current company, or raise 404.

    A missing row, another company's row and (when the caller adds an owner filter)
    another owner's row all give the same 404, so existence is never disclosed.
    """
    if isinstance(queryset_or_model, type) and issubclass(queryset_or_model, models.Model):
        queryset = queryset_or_model.objects.all()
    else:
        queryset = queryset_or_model
    try:
        return queryset.get(company_id=require_company_id(), **lookup)
    except queryset.model.DoesNotExist as exc:
        raise NotFound() from exc


class IsActiveAdmin(BasePermission):
    """Role check, evaluated before any object lookup (403 before 404)."""

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.role == "admin")


class IsActiveEmployee(BasePermission):
    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.role == "employee")
