"""KPI domain logic (B6): rule validation, the evaluator, decisions, manual points, ranks.

Mirrors frontend/src/lib/schemas/work.ts, lib/logic/kpi.ts and lib/logic/rankings.ts.
"""

import datetime as dt
import hashlib
import json
import re
import uuid
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from attendance.leave import iso_utc
from attendance.models import OvertimeEntry
from attendance.policy import business_today
from core.errors import ContractError
from kpi.models import (
    CONDITION_EVENT,
    DIRECTIONS,
    AutomaticEvent,
    KpiCandidate,
    KpiDecision,
    KpiRule,
    KpiRuleDepartment,
    KpiRuleVersion,
    PointEntry,
)
from people.models import Department, Employee

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
RULE_FIELDS = {
    "id",
    "version",
    "name",
    "event",
    "condition",
    "threshold",
    "direction",
    "points",
    "departmentIds",
    "maxPerDay",
    "enabled",
}
MANUAL_FIELDS = {"employeeId", "direction", "points", "reason", "notify", "adjustsEntryId"}


def _number(value):
    value = Decimal(value)
    return int(value) if value == value.to_integral_value() else float(value)


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


# --- wire shapes ---


def rule_dto(rule: KpiRule) -> dict:
    return {
        "id": rule.public_id,
        "version": rule.version,
        "name": rule.name,
        "event": rule.event,
        "condition": rule.condition,
        "threshold": _number(rule.threshold),
        "direction": rule.direction,
        "points": rule.points,
        "departmentIds": sorted(
            d.department.public_id for d in rule.departments.select_related("department")
        ),
        "maxPerDay": rule.max_per_day,
        "enabled": rule.enabled,
    }


def candidate_dto(c: KpiCandidate) -> dict:
    body = {
        "id": c.public_id,
        "employeeId": c.employee.employee_code,
        "eventId": c.automatic_event.public_id,
        "ruleId": c.rule_key,
        "ruleVersion": c.rule_version,
        "ruleName": c.rule_name,
        "eventDate": c.event_date.isoformat(),
        "proposedPoints": c.proposed_points,
        "reason": c.reason,
        "status": c.status,
        "createdAt": iso_utc(c.created_at),
    }
    if c.decided_at:
        body["decidedAt"] = iso_utc(c.decided_at)
        body["decidedBy"] = c.decided_by.username if c.decided_by_id else ""
    if c.decision_reason:
        body["decisionReason"] = c.decision_reason
    entry = getattr(c, "entry", None) if c.status == "approved" else None
    if entry is not None:
        body["appliedEntryId"] = entry.public_id
    return body


def point_dto(p: PointEntry) -> dict:
    source = (
        {"kind": "rule", "ruleName": p.rule_name}
        if p.source_kind == "rule"
        else {"kind": "manual", "by": p.by_name}
    )
    body = {
        "id": p.public_id,
        "employeeId": p.employee.employee_code,
        "date": p.entry_date.isoformat(),
        "points": p.points,
        "reason": p.reason,
        "source": source,
        "createdAt": iso_utc(p.created_at),
    }
    if p.entry_time:
        body["time"] = p.entry_time.strftime("%H:%M")
    if p.created_by_id:
        body["createdBy"] = p.created_by.username
    if p.adjusts_entry_id:
        body["adjustsEntryId"] = p.adjusts_entry.public_id
    if p.candidate_id:
        body["candidateId"] = p.candidate.public_id
    return body


def candidates_qs():
    return KpiCandidate.objects.select_related(
        "employee", "automatic_event", "decided_by", "entry"
    ).order_by("-event_date", "-created_at", "public_id")


def points_qs():
    return PointEntry.objects.select_related(
        "employee", "created_by", "adjusts_entry", "candidate"
    ).order_by("-entry_date", "-created_at", "public_id")


def rules_qs():
    return KpiRule.objects.filter(archived_at__isnull=True).order_by("created_at", "public_id")


def parse_month(value, errors, field="month"):
    if value in (None, ""):
        return None
    if not isinstance(value, str) or not MONTH_RE.match(value):
        errors[field] = ["Use a real month (YYYY-MM)."]
        return None
    return value


# --- rules ---


def validate_rule(data) -> dict:
    if not isinstance(data, dict):
        raise ValidationError({"body": ["Send a KPI rule object."]})
    errors: dict[str, list[str]] = {}
    for key in sorted(set(data) - RULE_FIELDS):
        errors[key] = ["This field is not allowed."]
    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        errors["name"] = ["This field is required."]
    elif len(name.strip()) > 100:
        errors["name"] = ["Use at most 100 characters."]
    event, condition = data.get("event"), data.get("condition")
    if condition not in CONDITION_EVENT:
        errors["condition"] = ["Unknown condition."]
    elif CONDITION_EVENT[condition] != event:
        errors["condition"] = ["This condition does not fit the event."]
    threshold = data.get("threshold")
    if not _is_number(threshold) or not 0 <= threshold <= 10000:
        errors["threshold"] = ["Use a number from 0 to 10,000."]
    if data.get("direction") not in DIRECTIONS:
        errors["direction"] = ["Must be reward or deduct."]
    for key in ("points", "maxPerDay"):
        if not _is_int(data.get(key)) or not 1 <= data[key] <= 100:
            errors[key] = ["Use a whole number from 1 to 100."]
    if not isinstance(data.get("enabled"), bool):
        errors["enabled"] = ["Must be true or false."]
    dept_ids = data.get("departmentIds")
    departments = []
    if not isinstance(dept_ids, list) or not all(isinstance(i, str) for i in dept_ids):
        errors["departmentIds"] = ["Give a list of department IDs."]
    else:
        departments = list(Department.objects.filter(public_id__in=set(dept_ids)))
        if len(departments) != len(set(dept_ids)):
            errors["departmentIds"] = ["Every department must exist."]
    if errors:
        raise ValidationError(errors)
    return {
        "name": name.strip(),
        "event": event,
        "condition": condition,
        "threshold": Decimal(str(threshold)),
        "direction": data["direction"],
        "points": data["points"],
        "max_per_day": data["maxPerDay"],
        "enabled": data["enabled"],
        "departments": departments,
    }


def save_rule(request, values: dict, rule: KpiRule | None) -> KpiRule:
    """Create (rule None) or edit (new version). Old candidates keep their snapshot."""
    departments = values.pop("departments")
    if rule is None:
        rule = KpiRule.objects.create(public_id=f"rule-{uuid.uuid4().hex[:12]}", **values)
        action = "kpi.rule_created"
    else:
        for key, value in values.items():
            setattr(rule, key, value)
        rule.version += 1
        rule.save()
        rule.departments.all().delete()
        action = "kpi.rule_updated"
    for department in departments:
        KpiRuleDepartment.objects.create(rule=rule, department=department)
    snapshot = rule_dto(rule)
    KpiRuleVersion.objects.create(
        rule=rule, version=rule.version, snapshot=snapshot, actor_user=request.user
    )
    _audit(request, action, "kpi_rule", rule.public_id, {"version": rule.version})
    return rule


# --- evaluator ---


def rule_matches(rule: KpiRule, employee: Employee, event: str, condition: str, value) -> bool:
    if not rule.enabled or rule.archived_at or rule.event != event or rule.condition != condition:
        return False
    dept_ids = [d.department_id for d in rule.departments.all()]
    if dept_ids and employee.department_id not in dept_ids:
        return False
    if condition in ("late_minutes", "early_minutes"):
        return value > rule.threshold
    return value >= rule.threshold


@transaction.atomic
def evaluate_event(
    *, employee, key, date, event, condition, value, reason=None
) -> list[KpiCandidate]:
    """Snapshot a source event once and queue candidates. Applies no points.

    A second call with the same key is a no-op, so rule edits never replay history.
    `maxPerDay` caps absolute proposed points per rule/employee/day, rejected included.
    """
    from payroll.services import lock_months

    lock_months(date, date)
    value = Decimal(str(value))
    if AutomaticEvent.objects.filter(public_id=key).exists():
        return []
    try:
        with transaction.atomic():
            auto = AutomaticEvent.objects.create(
                public_id=key,
                employee=employee,
                event_date=date,
                event=event,
                condition=condition,
                value=value,
            )
    except IntegrityError:
        return []  # a concurrent evaluation of the same event won
    made = []
    rules = rules_qs().filter(event=event, condition=condition).prefetch_related("departments")
    for rule in rules:
        if not rule_matches(rule, employee, event, condition, value):
            continue
        used = sum(
            abs(p)
            for p in KpiCandidate.objects.filter(
                employee=employee, rule_key=rule.public_id, event_date=date
            ).values_list("proposed_points", flat=True)
        )
        units = int(value) if condition in ("approved_hours", "overdue_days") else 1
        magnitude = max(0, min(rule.max_per_day - used, units * rule.points))
        if not magnitude:
            continue
        sign = 1 if rule.direction == "reward" else -1
        made.append(
            KpiCandidate.objects.create(
                public_id=f"candidate:{key}:{rule.public_id}:{rule.version}",
                employee=employee,
                automatic_event=auto,
                rule=rule,
                rule_key=rule.public_id,
                rule_version=str(rule.version),
                rule_name=rule.name,
                event_date=date,
                event_value=value,
                proposed_points=magnitude * sign,
                reason=(reason or rule.name)[:200],
            )
        )
    return made


def queue_overtime(entry: OvertimeEntry) -> list[KpiCandidate]:
    """Approved overtime time -> an `overtime_approved` event (B4 hand-off)."""
    if not entry.proposed_points:
        return []
    return evaluate_event(
        employee=entry.employee,
        key=f"overtime:{entry.public_id}",
        date=entry.work_date,
        event="overtime_approved",
        condition="approved_hours",
        value=entry.proposed_points,
        reason=entry.reason,
    )


def queue_task_completion(task) -> list[KpiCandidate]:
    """First completion of a task -> `task_completed / hours_early` (whole days early x 24)."""
    if not task.completed_date:
        return []
    hours = max(0, (task.original_due - task.completed_date).days) * 24
    return evaluate_event(
        employee=task.employee,
        key=f"task-completed:{task.public_id}",
        date=task.completed_date,
        event="task_completed",
        condition="hours_early",
        value=hours,
        reason=f"Task done early — {task.title}",
    )


def queue_late_checkin(record):
    """A real late check-in proposes a deduction; it never applies points."""
    from attendance.leave import approved_leave, scheduled
    from attendance.policy import effective_status, local_time, minutes_of, policy_for

    employee, day = record.employee, record.work_date
    if (
        not scheduled(employee, day)
        or approved_leave([employee.pk], day, day).exists()
        or effective_status(record, employee, policy_for(employee.company_id))
        not in ("on_time", "late")
    ):
        return []
    return evaluate_event(
        employee=employee,
        key=f"check-in:{employee.employee_code}:{day}",
        date=day,
        event="check_in",
        condition="late_minutes",
        value=minutes_of(local_time(record.check_in_at)) - minutes_of(employee.office_start),
        reason="Late check-in",
    )


def queue_overdue_tasks(day=None):
    """Daily cron source, evaluated once for each task's immutable original deadline."""
    from tasks.models import Task

    day = day or business_today()
    made = []
    for task in (
        Task.objects.filter(original_due__lt=day, deleted_at__isnull=True)
        .exclude(status="done")
        .select_related("employee")
    ):
        made.extend(
            evaluate_event(
                employee=task.employee,
                key=f"task-overdue:{task.public_id}:{task.original_due}",
                date=day,
                event="task_overdue",
                condition="overdue_days",
                value=(day - task.original_due).days,
                reason=f"Task overdue — {task.title}",
            )
        )
    return made


# --- decisions ---


def decide(request, public_id: str, data) -> KpiCandidate:
    if not isinstance(data, dict):
        data = {}
    errors: dict[str, list[str]] = {}
    for key in sorted(set(data) - {"status", "reason"}):
        errors[key] = ["This field is not allowed."]
    status, reason = data.get("status"), data.get("reason", "")
    if status not in ("approved", "rejected"):
        errors["status"] = ["Must be approved or rejected."]
    if reason is None:
        reason = ""
    if not isinstance(reason, str):
        errors["reason"] = ["Must be text."]
        reason = ""
    reason = reason.strip()
    if len(reason) > 1000:
        errors["reason"] = ["Use at most 1,000 characters."]
    elif status == "rejected" and not reason:
        errors["reason"] = ["A reason is required to reject."]
    # 404 comes before 422 for an unknown candidate.
    from core.access import get_scoped_or_404

    get_scoped_or_404(KpiCandidate, public_id=public_id)
    if errors:
        raise ValidationError(errors)

    with transaction.atomic():
        from payroll.services import lock_months

        source = KpiCandidate.objects.get(public_id=public_id)
        months = lock_months(source.event_date, source.event_date, allow_finalized=True)
        candidate = KpiCandidate.objects.select_for_update().get(public_id=public_id)
        if candidate.status != "pending":
            if candidate.status == status and candidate.decision_reason == reason:
                return candidates_qs().get(pk=candidate.pk)  # exact retry
            raise ContractError(409, "conflict", message="This candidate was already decided.")
        if status == "approved" and months[0].status == "finalized":
            raise ContractError(409, "conflict", message="This payroll month is finalized.")
        now = timezone.now()
        candidate.status, candidate.decided_by, candidate.decided_at = status, request.user, now
        candidate.decision_reason = reason
        candidate.save()
        KpiDecision.objects.create(
            candidate=candidate, status=status, reason=reason, actor_user=request.user
        )
        if status == "approved":
            PointEntry.objects.create(
                public_id=f"approved:{candidate.public_id}",
                employee=candidate.employee,
                entry_date=candidate.event_date,
                points=candidate.proposed_points,
                reason=candidate.reason,
                source_kind="rule",
                rule_name=candidate.rule_name,
                created_by=request.user,
                candidate=candidate,
            )
        _sync_overtime(candidate)
        _audit(
            request,
            f"kpi.candidate_{status}",
            "kpi_candidate",
            candidate.public_id,
            {"points": candidate.proposed_points},
        )
    return candidates_qs().get(pk=candidate.pk)


def _sync_overtime(candidate: KpiCandidate) -> None:
    key = candidate.automatic_event.public_id
    if not key.startswith("overtime:"):
        return
    entry = OvertimeEntry.objects.filter(public_id=key.removeprefix("overtime:")).first()
    if entry is None:
        return
    rows = KpiCandidate.objects.filter(automatic_event=candidate.automatic_event)
    entry.kpi_status = candidate.status
    entry.awarded = rows.filter(status="approved").aggregate(s=Sum("proposed_points"))["s"] or 0
    entry.save(update_fields=["kpi_status", "awarded", "updated_at"])


# --- manual points ---


def _fingerprint(actor, value: dict) -> str:
    canonical = json.dumps({"actor": actor.username, **value}, sort_keys=True)
    return hashlib.sha256(canonical.encode()).hexdigest()


def validate_manual(data) -> dict:
    if not isinstance(data, dict):
        raise ValidationError({"body": ["Send a manual points object."]})
    errors: dict[str, list[str]] = {}
    for key in sorted(set(data) - MANUAL_FIELDS):
        errors[key] = ["This field is not allowed."]
    employee_id = data.get("employeeId")
    if not isinstance(employee_id, str) or not employee_id.strip():
        errors["employeeId"] = ["This field is required."]
    if data.get("direction") not in DIRECTIONS:
        errors["direction"] = ["Must be reward or deduct."]
    if not _is_int(data.get("points")) or not 1 <= data["points"] <= 100:
        errors["points"] = ["Use a whole number from 1 to 100."]
    reason = data.get("reason")
    if not isinstance(reason, str) or not reason.strip():
        errors["reason"] = ["A reason is required."]
    elif len(reason.strip()) > 200:
        errors["reason"] = ["Use at most 200 characters."]
    if not isinstance(data.get("notify"), bool):
        errors["notify"] = ["Must be true or false."]
    adjusts = data.get("adjustsEntryId")
    if adjusts is not None and (not isinstance(adjusts, str) or not adjusts.strip()):
        errors["adjustsEntryId"] = ["Give the original entry ID."]
    if errors:
        raise ValidationError(errors)
    value = {
        "employeeId": employee_id.strip(),
        "direction": data["direction"],
        "points": data["points"],
        "reason": reason.strip(),
        "notify": data["notify"],
    }
    if adjusts:
        value["adjustsEntryId"] = adjusts.strip()
    return value


@transaction.atomic
def add_manual(request, value: dict, key: str) -> PointEntry:
    """Idempotent per (company, actor, key). Corrections are bounded linked entries."""
    actor = request.user
    from core.models import Company
    from payroll.services import lock_months

    Company.objects.select_for_update().get(pk=actor.company_id)
    fingerprint = _fingerprint(actor, value)
    existing = PointEntry.objects.filter(created_by=actor, idempotency_key=key).first()
    if existing is not None:
        if existing.request_fingerprint != fingerprint:
            raise ContractError(409, "conflict", message="This key was used for another request.")
        return existing
    employee = Employee.objects.filter(employee_code=value["employeeId"]).first()
    if employee is None:
        raise ValidationError({"employeeId": ["Unknown employee."]})
    signed = value["points"] * (1 if value["direction"] == "reward" else -1)
    try:
        with transaction.atomic():
            day = business_today()
            lock_months(day, day)
            original = None
            if value.get("adjustsEntryId"):
                original = (
                    PointEntry.objects.select_for_update()
                    .filter(public_id=value["adjustsEntryId"])
                    .first()
                )
                if (
                    original is None
                    or original.employee_id != employee.pk
                    or original.points * signed >= 0
                ):
                    raise ValidationError(
                        {"adjustsEntryId": ["Correct an entry of this employee, opposite sign."]}
                    )
                used = sum(abs(p) for p in original.corrections.values_list("points", flat=True))
                if used + value["points"] > abs(original.points):
                    raise ValidationError(
                        {"points": ["Corrections cannot exceed the original entry."]}
                    )
            entry = PointEntry.objects.create(
                public_id=f"pt-{uuid.uuid4().hex[:12]}",
                employee=employee,
                entry_date=day,
                points=signed,
                reason=value["reason"],
                source_kind="manual",
                by_name=actor.full_name,
                created_by=actor,
                adjusts_entry=original,
                notify=value["notify"],
                idempotency_key=key,
                request_fingerprint=fingerprint,
            )
            _audit(
                request,
                "points.correction" if original else "points.manual",
                "point_entry",
                entry.public_id,
                {
                    "employeeId": employee.employee_code,
                    "points": signed,
                    "adjustsEntryId": original.public_id if original else None,
                },
            )
            from notifications.services import enabled, notify

            if value["notify"] and enabled(actor.company_id, "points"):
                sign = "+" if signed > 0 else ""
                notify(
                    company_id=actor.company_id,
                    event_key=f"points:{entry.public_id}",
                    title="Points updated",
                    body=f"{sign}{signed} points: {value['reason']}",
                    audience="employee",
                    users=[employee.user],
                    related=("point_entry", entry.public_id),
                )
    except IntegrityError:
        # A concurrent retry with the same key won the insert.
        existing = PointEntry.objects.filter(created_by=actor, idempotency_key=key).first()
        if existing is None or existing.request_fingerprint != fingerprint:
            raise ContractError(409, "conflict") from None
        return existing
    return entry


# --- totals and leaderboard ---


def week_range(day: dt.date):
    start = day - dt.timedelta(days=day.weekday())  # Monday
    return start, start + dt.timedelta(days=6)


def month_range(day: dt.date):
    start = day.replace(day=1)
    nxt = (start + dt.timedelta(days=32)).replace(day=1)
    return start, nxt - dt.timedelta(days=1)


def _ranks(employees, totals):
    rows = sorted(
        employees,
        key=lambda e: (-totals.get(e.pk, 0), e.user.full_name, e.employee_code),
    )
    ranks, rank, previous = {}, 0, None
    for index, e in enumerate(rows):
        score = totals.get(e.pk, 0)
        if index == 0 or score != previous:
            rank = index + 1
        ranks[e.pk], previous = rank, score
    return rows, ranks


def _totals(qs):
    return {
        row["employee_id"]: row["s"] for row in qs.values("employee_id").annotate(s=Sum("points"))
    }


def kpi_leaderboard(period: str, today: dt.date | None = None) -> list[dict]:
    """Applied ledger only (pending/rejected candidates never reach point_entries)."""
    today = today or business_today()
    employees = list(Employee.objects.select_related("user", "department"))
    ledger = PointEntry.objects.all()
    previous_ranks = {}
    if period == "all":
        totals = _totals(ledger)
    else:
        span = week_range if period == "weekly" else month_range
        start, end = span(today)
        prev_start, prev_end = span(start - dt.timedelta(days=1))
        totals = _totals(ledger.filter(entry_date__range=(start, end)))
        prior = ledger.filter(entry_date__range=(prev_start, prev_end))
        if prior.exists():
            eligible = [e for e in employees if e.joining_date <= prev_end]
            _, previous_ranks = _ranks(eligible, _totals(prior))
    rows, ranks = _ranks(employees, totals)
    result = []
    for e in rows:
        item = {
            "employee": {
                "id": e.employee_code,
                "fullName": e.user.full_name,
                "departmentId": e.department.public_id,
                "avatarTone": e.user.avatar_tone,
            },
            "rank": ranks[e.pk],
            "value": totals.get(e.pk, 0),
        }
        if e.pk in previous_ranks:
            item["previousRank"] = previous_ranks[e.pk]
        result.append(item)
    return result


def _audit(request, action, subject_type, subject_id, metadata):
    from core.audit import record_audit

    record_audit(
        request,
        action=action,
        subject_type=subject_type,
        subject_public_id=subject_id,
        metadata=metadata,
    )
