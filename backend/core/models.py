"""Company root table and the tenant base models (docs/backend-plan.md, notation T/A/P)."""

import uuid

from django.db import models
from django.db.models import Q

from core.tenancy import TenantManager


class Company(models.Model):
    """Root tenant. Its primary key column is `company_id` (UUID)."""

    company_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)
    slug = models.CharField(max_length=100, unique=True)
    timezone = models.CharField(max_length=64, default="Asia/Dhaka")
    currency = models.CharField(max_length=3, default="BDT")
    locale = models.CharField(max_length=16, default="en")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "companies"
        constraints = [
            models.CheckConstraint(
                condition=Q(timezone="Asia/Dhaka"), name="companies_timezone_dhaka"
            ),
            models.CheckConstraint(condition=Q(currency="BDT"), name="companies_currency_bdt"),
        ]

    def __str__(self) -> str:
        return self.name


class TenantModel(models.Model):
    """Base "T": bigint id, required company_id, created_at/updated_at.

    `objects` is fail-closed and company-scoped. `all_companies` is the explicit unscoped
    manager for commands and framework internals only; never use it in a request path.
    """

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, db_column="company_id", related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = TenantManager()
    all_companies = models.Manager()  # noqa: DJ012 (a manager, not a field)

    class Meta:
        abstract = True
        base_manager_name = "all_companies"


class AppendOnlyTenantModel(models.Model):
    """Base "A": like T without updated_at. Rows are never updated or deleted."""

    company = models.ForeignKey(
        Company, on_delete=models.PROTECT, db_column="company_id", related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    objects = TenantManager()
    all_companies = models.Manager()  # noqa: DJ012 (a manager, not a field)

    class Meta:
        abstract = True
        base_manager_name = "all_companies"


class PublicIdMixin(models.Model):
    """Adds "P": a string public_id used on the wire, unique per company."""

    public_id = models.CharField(max_length=200)

    class Meta:
        abstract = True
