"""Company-wide complaints: public thread, admin-only internal notes and status history."""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyError, AppendOnlyTenantModel, PublicIdMixin, TenantModel

CATEGORIES = ["Tools & access", "Facilities", "Workplace", "Salary", "Other"]
RESOLUTIONS = ["review", "resolved", "unsolved"]
VALIDITIES = ["unassessed", "valid", "invalid"]


class Complaint(TenantModel, PublicIdMixin):
    # Null only for legacy anonymous rows: such a complaint is anonymous to everyone.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=40)
    body = models.CharField(max_length=2000)
    tagged_ids = models.JSONField(default=list)
    hide_name = models.BooleanField(default=False)
    raised_at = models.DateTimeField()
    resolution = models.CharField(max_length=16, default="review")
    validity = models.CharField(max_length=16, default="unassessed")
    version = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "complaints"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="complaint_public_uq"),
            models.CheckConstraint(condition=Q(category__in=CATEGORIES), name="complaint_category"),
            models.CheckConstraint(
                condition=Q(resolution__in=RESOLUTIONS), name="complaint_resolution"
            ),
            models.CheckConstraint(condition=Q(validity__in=VALIDITIES), name="complaint_validity"),
        ]
        indexes = [models.Index(fields=["company", "raised_at"])]

    def __str__(self):
        return self.public_id


class ComplaintMessage(TenantModel, PublicIdMixin):
    complaint = models.ForeignKey(Complaint, on_delete=models.PROTECT, related_name="messages")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    body = models.CharField(max_length=2000)
    internal = models.BooleanField(default=False)
    sent_at = models.DateTimeField()

    class Meta:
        db_table = "complaint_messages"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="complaint_message_public_uq"
            ),
        ]
        indexes = [models.Index(fields=["company", "complaint", "sent_at"])]

    def __str__(self):
        return self.public_id


class ComplaintStatusEvent(AppendOnlyTenantModel, PublicIdMixin):
    complaint = models.ForeignKey(Complaint, on_delete=models.PROTECT, related_name="events")
    by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField()
    from_resolution = models.CharField(max_length=16)
    to_resolution = models.CharField(max_length=16)
    from_validity = models.CharField(max_length=16)
    to_validity = models.CharField(max_length=16)

    class Meta:
        db_table = "complaint_status_events"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="complaint_event_public_uq"
            ),
        ]

    def __str__(self):
        return self.public_id

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("Complaint status events cannot be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("Complaint status events cannot be deleted.")


class ComplaintDraft(TenantModel):
    """One unsent complaint per employee; sending a complaint clears it."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    subject = models.CharField(max_length=120, blank=True)
    category = models.CharField(max_length=40, blank=True)
    body = models.CharField(max_length=2000, blank=True)
    tagged_ids = models.JSONField(default=list)
    hide_name = models.BooleanField(default=False)

    class Meta:
        db_table = "complaint_drafts"

    def __str__(self):
        return str(self.user_id)
