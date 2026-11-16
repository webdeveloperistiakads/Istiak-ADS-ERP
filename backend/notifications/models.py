"""In-app notification records (B4b writes them; listing/delivery arrives in B9)."""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyTenantModel, PublicIdMixin, TenantModel


class Notification(AppendOnlyTenantModel, PublicIdMixin):
    """A sanitized message for one audience. Per-user read state lives in receipts."""

    event_key = models.CharField(max_length=300)
    title = models.CharField(max_length=200)
    body = models.CharField(max_length=2000)
    audience = models.CharField(max_length=16)
    related_type = models.CharField(max_length=40, blank=True, default="")
    related_public_id = models.CharField(max_length=200, blank=True, default="")
    occurred_at = models.DateTimeField()

    class Meta:
        db_table = "notifications"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "event_key", "audience"], name="notifications_event_uq"
            ),
            models.UniqueConstraint(
                fields=["company", "public_id"], name="notifications_public_id_uq"
            ),
            models.CheckConstraint(
                condition=Q(audience__in=["employee", "admin"]), name="notifications_audience"
            ),
        ]

    def __str__(self) -> str:
        return self.event_key


class NotificationReceipt(TenantModel):
    notification = models.ForeignKey(Notification, on_delete=models.PROTECT, related_name="+")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    read_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "notification_receipts"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "notification", "user"], name="notification_receipts_uq"
            )
        ]
        indexes = [models.Index(fields=["company", "user", "read_at"])]

    def __str__(self) -> str:
        return f"{self.notification_id}->{self.user_id}"
