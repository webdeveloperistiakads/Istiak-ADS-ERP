"""Tenant (company) context.

Business queries go through `TenantManager`, which fails closed: without an active company
context it raises instead of returning every company's rows. Middleware (B2) sets the context
from the signed-in user; commands/jobs set it explicitly with `tenant_context(company)`.
"""

from __future__ import annotations

import contextlib
import uuid
from collections.abc import Iterator
from contextvars import ContextVar

from django.db import models

_current_company_id: ContextVar[uuid.UUID | None] = ContextVar("current_company_id", default=None)


class TenantContextMissing(RuntimeError):
    """A tenant-scoped query ran without a company context."""


def get_current_company_id() -> uuid.UUID | None:
    return _current_company_id.get()


def require_company_id() -> uuid.UUID:
    company_id = _current_company_id.get()
    if company_id is None:
        raise TenantContextMissing("No company context is active for a tenant-scoped query.")
    return company_id


@contextlib.contextmanager
def tenant_context(company) -> Iterator[None]:
    """Run a block for one company; always restores the previous context."""
    company_id = company if isinstance(company, uuid.UUID) else company.company_id
    token = _current_company_id.set(company_id)
    try:
        yield
    finally:
        _current_company_id.reset(token)


class TenantQuerySet(models.QuerySet):
    pass


class TenantManager(models.Manager.from_queryset(TenantQuerySet)):
    """Default manager for tenant models: always filtered to the current company."""

    def get_queryset(self) -> TenantQuerySet:
        return super().get_queryset().filter(company_id=require_company_id())

    def create(self, **kwargs):
        company_id = require_company_id()
        given = kwargs.get("company_id") or getattr(kwargs.get("company"), "company_id", None)
        if given is not None and given != company_id:
            raise TenantContextMissing("Cannot create a row for another company.")
        kwargs.pop("company", None)
        kwargs["company_id"] = company_id
        return super().create(**kwargs)
