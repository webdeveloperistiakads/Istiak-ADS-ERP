"""Employee-owned tasks and their append-only history (B5)."""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyTenantModel, PublicIdMixin, TenantModel

STATUSES = ["pending", "in_progress", "done", "blocked"]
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
    status = models.CharField(max_length=16, default="pending")
    due_date = models.DateField()
    original_due = models.DateField()
    due_time = models.TimeField(null=True, blank=True)
    completed_date = models.DateField(null=True, blank=True)
    legacy_assigned_by = models.CharField(max_length=80, blank=True, default="")
    deleted_at = models.DateTimeField(null=True, blank=True)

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

    def __str__(self) -> str:
        return self.public_id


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
