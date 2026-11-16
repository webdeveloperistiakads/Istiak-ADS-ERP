"""KPI rules, automatic events, candidates, decisions and the points ledger (B6).

Only `point_entries` counts toward totals and ranks. Automatic proposals wait in
`kpi_candidates` until an admin approves them; approval inserts exactly one ledger row
(unique per candidate). Ledger rows are append-only: corrections are new linked rows.
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import AppendOnlyError, AppendOnlyTenantModel, PublicIdMixin, TenantModel

EVENTS = [
    "check_in",
    "check_out",
    "task_completed",
    "task_overdue",
    "report_submitted",
    "report_missing",
    "overtime_approved",
]
CONDITION_EVENT = {
    "late_minutes": "check_in",
    "early_minutes": "check_out",
    "on_time_days": "check_in",
    "hours_early": "task_completed",
    "overdue_days": "task_overdue",
    "report_on_time": "report_submitted",
    "report_missing": "report_missing",
    "approved_hours": "overtime_approved",
    "first_review": "task_completed",
}
DIRECTIONS = ["reward", "deduct"]
CANDIDATE_STATUSES = ["pending", "approved", "rejected"]


class _AppendOnly:
    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError(f"{self._meta.db_table} rows cannot be updated.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError(f"{self._meta.db_table} rows cannot be deleted.")


class KpiRule(TenantModel, PublicIdMixin):
    """Current state of a rule. Every create/edit also writes a `KpiRuleVersion` snapshot."""

    name = models.CharField(max_length=100)
    event = models.CharField(max_length=32)
    condition = models.CharField(max_length=32)
    threshold = models.DecimalField(max_digits=9, decimal_places=2)
    direction = models.CharField(max_length=8)
    points = models.PositiveSmallIntegerField()
    max_per_day = models.PositiveSmallIntegerField()
    enabled = models.BooleanField(default=True)
    version = models.PositiveIntegerField(default=1)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "kpi_rules"
        constraints = [
            models.UniqueConstraint(fields=["company", "public_id"], name="kpi_rules_public_id_uq"),
            models.CheckConstraint(condition=Q(event__in=EVENTS), name="kpi_rules_event_valid"),
            models.CheckConstraint(
                condition=Q(condition__in=list(CONDITION_EVENT)), name="kpi_rules_condition_valid"
            ),
            models.CheckConstraint(
                condition=Q(direction__in=DIRECTIONS), name="kpi_rules_direction_valid"
            ),
            models.CheckConstraint(
                condition=Q(points__gte=1, points__lte=100), name="kpi_rules_points_range"
            ),
            models.CheckConstraint(
                condition=Q(max_per_day__gte=1, max_per_day__lte=100),
                name="kpi_rules_max_per_day_range",
            ),
            models.CheckConstraint(
                condition=Q(threshold__gte=0, threshold__lte=10000),
                name="kpi_rules_threshold_range",
            ),
        ]

    def __str__(self) -> str:
        return self.public_id


class KpiRuleDepartment(TenantModel):
    """Departments a rule is limited to (none = every department)."""

    rule = models.ForeignKey(KpiRule, on_delete=models.CASCADE, related_name="departments")
    department = models.ForeignKey("people.Department", on_delete=models.PROTECT, related_name="+")

    class Meta:
        db_table = "kpi_rule_departments"
        constraints = [
            models.UniqueConstraint(fields=["rule", "department"], name="kpi_rule_departments_uq")
        ]

    def __str__(self) -> str:
        return f"{self.rule_id}:{self.department_id}"


class KpiRuleVersion(_AppendOnly, AppendOnlyTenantModel):
    """Immutable snapshot of each rule version (the KpiRule wire shape)."""

    rule = models.ForeignKey(KpiRule, on_delete=models.PROTECT, related_name="versions")
    version = models.PositiveIntegerField()
    snapshot = models.JSONField()
    actor_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )

    class Meta:
        db_table = "kpi_rule_versions"
        constraints = [
            models.UniqueConstraint(fields=["rule", "version"], name="kpi_rule_versions_uq")
        ]

    def __str__(self) -> str:
        return f"{self.rule_id}v{self.version}"


class AutomaticEvent(_AppendOnly, AppendOnlyTenantModel, PublicIdMixin):
    """A source event, evaluated exactly once (also when no rule matched).

    `public_id` is the stable source key (e.g. `overtime:OT-5`), so later rule edits can
    never re-evaluate an old event.
    """

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    event_date = models.DateField()
    event = models.CharField(max_length=32)
    condition = models.CharField(max_length=32)
    value = models.DecimalField(max_digits=9, decimal_places=2)

    class Meta:
        db_table = "automatic_events"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="automatic_events_public_id_uq"
            )
        ]
        indexes = [models.Index(fields=["company", "employee", "event_date"])]

    def __str__(self) -> str:
        return self.public_id


class KpiCandidate(TenantModel, PublicIdMixin):
    """A proposed +/- award. Never counts until approved (then a PointEntry exists)."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    automatic_event = models.ForeignKey(
        AutomaticEvent, on_delete=models.PROTECT, related_name="candidates"
    )
    rule = models.ForeignKey(KpiRule, on_delete=models.PROTECT, null=True, related_name="+")
    rule_key = models.CharField(max_length=200)  # rule public id snapshot (or legacy:<name>)
    rule_version = models.CharField(max_length=20)
    rule_name = models.CharField(max_length=100)
    event_date = models.DateField()
    event_value = models.DecimalField(max_digits=9, decimal_places=2, default=0)
    proposed_points = models.SmallIntegerField()
    reason = models.CharField(max_length=200)
    status = models.CharField(max_length=10, default="pending")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_reason = models.CharField(max_length=1000, blank=True, default="")

    class Meta:
        db_table = "kpi_candidates"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="kpi_candidates_public_id_uq"
            ),
            models.UniqueConstraint(
                fields=["automatic_event", "rule_key"], name="kpi_candidates_event_rule_uq"
            ),
            models.CheckConstraint(
                condition=Q(status__in=CANDIDATE_STATUSES), name="kpi_candidates_status_valid"
            ),
            models.CheckConstraint(
                condition=~Q(proposed_points=0), name="kpi_candidates_points_nonzero"
            ),
        ]
        indexes = [
            models.Index(fields=["company", "status", "event_date"]),
            models.Index(fields=["company", "employee", "rule_key", "event_date"]),
        ]

    def __str__(self) -> str:
        return self.public_id


class KpiDecision(_AppendOnly, AppendOnlyTenantModel):
    """Append-only decision history of a candidate."""

    candidate = models.ForeignKey(KpiCandidate, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=10)
    reason = models.CharField(max_length=1000, blank=True, default="")
    actor_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )

    class Meta:
        db_table = "kpi_decisions"
        constraints = [
            models.UniqueConstraint(fields=["candidate"], name="kpi_decisions_one_per_candidate"),
            models.CheckConstraint(
                condition=Q(status__in=["approved", "rejected"]), name="kpi_decisions_status"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.candidate_id}:{self.status}"


class PointEntry(_AppendOnly, AppendOnlyTenantModel, PublicIdMixin):
    """The applied ledger. Positive = reward, negative = deduction, never zero."""

    employee = models.ForeignKey("people.Employee", on_delete=models.PROTECT, related_name="+")
    entry_date = models.DateField()
    entry_time = models.TimeField(null=True, blank=True)
    points = models.SmallIntegerField()
    reason = models.CharField(max_length=200)
    source_kind = models.CharField(max_length=8)  # rule | manual
    rule_name = models.CharField(max_length=100, blank=True, default="")
    by_name = models.CharField(max_length=150, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, related_name="+"
    )
    candidate = models.OneToOneField(
        KpiCandidate, on_delete=models.PROTECT, null=True, blank=True, related_name="entry"
    )
    adjusts_entry = models.ForeignKey(
        "self", on_delete=models.PROTECT, null=True, blank=True, related_name="corrections"
    )
    notify = models.BooleanField(default=False)
    idempotency_key = models.CharField(max_length=100, blank=True, default="")
    request_fingerprint = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "point_entries"
        constraints = [
            models.UniqueConstraint(
                fields=["company", "public_id"], name="point_entries_public_id_uq"
            ),
            models.UniqueConstraint(
                fields=["company", "created_by", "idempotency_key"],
                condition=~Q(idempotency_key=""),
                name="point_entries_idempotency_uq",
            ),
            models.CheckConstraint(condition=~Q(points=0), name="point_entries_points_nonzero"),
            models.CheckConstraint(
                condition=Q(source_kind__in=["rule", "manual"]), name="point_entries_source_valid"
            ),
        ]
        indexes = [models.Index(fields=["company", "employee", "entry_date"])]

    def __str__(self) -> str:
        return self.public_id
