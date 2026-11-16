"""Synchronous audit log writes (append-only `audit_events`)."""

from core.models import AuditEvent


def record_audit(request, *, action: str, subject_type: str, subject_public_id: str, metadata=None):
    """Write one audit row in the current transaction. Metadata must hold no secrets."""
    actor = request.user
    return AuditEvent.all_companies.create(
        company_id=actor.company_id,
        actor_user=actor,
        action=action,
        subject_type=subject_type,
        subject_public_id=subject_public_id,
        request_id=getattr(request, "request_id", None),
        metadata=metadata or {},
    )
