import uuid

from django.utils import timezone

from notifications.models import Notification, NotificationReceipt


def notify(*, company_id, event_key, title, body, audience, users, related=("", "")):
    """Write one notification + receipts in the caller's transaction. Idempotent per event key."""
    notification, created = Notification.all_companies.get_or_create(
        company_id=company_id,
        event_key=event_key,
        audience=audience,
        defaults={
            "public_id": f"n-{uuid.uuid4().hex[:16]}",
            "title": title,
            "body": body,
            "related_type": related[0],
            "related_public_id": related[1],
            "occurred_at": timezone.now(),
        },
    )
    for user in users:
        NotificationReceipt.all_companies.get_or_create(
            company_id=company_id, notification=notification, user=user
        )
    return notification
