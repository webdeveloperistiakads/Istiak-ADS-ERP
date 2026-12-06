"""Employee-owned tasks and their append-only history (B5)."""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyTenantModel, PublicIdMixin, TenantModel

STATUSES = [
    "pending",
    "in_progress",
    "done",
    "blocked",
    "pending_activation",
    "not_started",
    "declined",
]
PRIORITIES = ["low", "medium", "high"]


class Task(TenantModel, PublicIdMixin):
    """Owned by one employee. `original_due` never changes; reschedules move `due_date` only."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    title = models.CharField(max_length=150)
    client = models.CharField(max_length=80, blank=True, default="")
    note = models.CharField(max_length=1000, blank=True, default="")
    priority = models.CharField(max_length=8, default="medium")
    status = models.CharField(max_length=24, default="pending")
    due_date = models.DateField(null=True, blank=True)
    original_due = models.DateField(null=True, blank=True)
    due_time = models.TimeField(null=True, blank=True)
    completed_date = models.DateField(null=True, blank=True)
    legacy_assigned_by = models.CharField(max_length=80, blank=True, default="")
    deleted_at = models.DateTimeField(null=True, blank=True)

    # Istiak AI task creation fields (additive)
    estimated_minutes = models.IntegerField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    due_at = models.DateTimeField(null=True, blank=True)
    estimate_reason = models.TextField(blank=True, default="")
    source = models.CharField(max_length=16, default="manual")
    original_text = models.TextField(blank=True, default="")
    assigned_to = models.ForeignKey(
        "people.Employee", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    declined_at = models.DateTimeField(null=True, blank=True)
    declined_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decline_reason = models.TextField(blank=True, default="")
    face_to_face_confirmed = models.BooleanField(default=False)

    class Meta:
        db_table = "tasks"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="tasks_public_id_uq"),
            models.CheckConstraint(condition=Q(status__in=STATUSES), name="tasks_status_valid"),
            models.CheckConstraint(
                condition=Q(priority__in=PRIORITIES), name="tasks_priority_valid"
            ),
        ]
        indexes = [
            models.Index(fields=["company", "employee", "status", "due_date"]),
            models.Index(fields=["company", "due_date", "status"]),
        ]

    def save(self, *args, **kwargs):
        if not self.assigned_to_id and self.employee_id:
            self.assigned_to_id = self.employee_id
        elif not self.employee_id and self.assigned_to_id:
            self.employee_id = self.assigned_to_id
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.public_id


class IrisTaskDraft(TenantModel):
    """Temporary drafts created by Istiak AI from text or voice (expires in 24h)."""

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        CONFIRMED = "confirmed", "Confirmed"
        DISCARDED = "discarded", "Discarded"
        EXPIRED = "expired", "Expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    payload = models.JSONField(default=list)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    expires_at = models.DateTimeField()
    confirmed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "iris_task_drafts"
        indexes = [
            models.Index(fields=["company", "user", "status"]),
        ]

    def __str__(self) -> str:
        return f"draft-{self.id}"


class TaskEvent(AppendOnlyTenantModel, PublicIdMixin):
    """created / edited / rescheduled / status / first_completed / deleted.

    `first_completed` has a stable key per task, so reopening and finishing again never
    creates a second completion (KPI uses the first one).
    """

    task = models.ForeignKey(Task, on_delete=models.PROTECT, related_name="+")
    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    event_key = models.CharField(max_length=240)
    event_type = models.CharField(max_length=32)
    from_state = models.JSONField(default=dict)
    to_state = models.JSONField(default=dict)
    occurred_at = models.DateTimeField()
    actor_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        db_table = "task_events"
        constraints = [
            models.UniqueConstraint(fields=["company", "event_key"], name="task_events_key_uq"),
            models.UniqueConstraint(
                fields=["company", "public_id"], name="task_events_public_id_uq"
            ),
        ]
        indexes = [models.Index(fields=["company", "task", "occurred_at"])]

    def __str__(self) -> str:
        return self.event_key
