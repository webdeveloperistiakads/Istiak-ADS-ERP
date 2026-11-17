"""KPI & points (B6).

Contract: POST /admin/kpi/rules, PUT/DELETE /admin/kpi/rules/{id}, GET /admin/kpi/candidates,
GET /me/kpi/candidates, POST /admin/kpi/candidates/{id}/decision, POST /admin/points/manual,
GET /employees/{employeeId}/points.
Supplemental: GET /admin/kpi/rules, GET /me/points, GET /leaderboards/kpi.

Rule and manual-point writes return WorkData after their transaction. Points are never edited or
deleted: there is no write route on a ledger row.
"""

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.models import OvertimeEntry
from attendance.views import overtime_list
from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from core.errors import ContractError
from kpi import services
from kpi.models import AutomaticEvent, KpiRule
from people.models import Employee


def _num(value):
    return int(value) if value == value.to_integral_value() else float(value)


def work_slice() -> dict:
    events = AutomaticEvent.objects.select_related("employee").order_by("event_date", "public_id")
    return {
        "rules": [services.rule_dto(r) for r in services.rules_qs()],
        "points": [services.point_dto(p) for p in services.points_qs()],
        "kpiCandidates": [services.candidate_dto(c) for c in services.candidates_qs()],
        "overtime": overtime_list(OvertimeEntry.objects.all()),
        "events": [
            {
                "id": e.public_id,
                "employeeId": e.employee.employee_code,
                "date": e.event_date.isoformat(),
                "event": e.event,
                "condition": e.condition,
                "value": _num(e.value),
            }
            for e in events
        ],
    }


def _month_filter(qs, month, field):
    if month:
        year, mon = month.split("-")
        qs = qs.filter(**{f"{field}__year": int(year), f"{field}__month": int(mon)})
    return qs


# --- rules ---


class AdminRulesView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        return Response([services.rule_dto(r) for r in services.rules_qs()])

    def post(self, request):
        """Empty or unknown id creates; an existing id behaves like PUT (contract)."""
        data = request.data if isinstance(request.data, dict) else None
        values = services.validate_rule(data)
        with transaction.atomic():
            rule = None
            if data.get("id"):
                rule = (
                    KpiRule.objects.select_for_update()
                    .filter(public_id=data["id"], archived_at__isnull=True)
                    .first()
                )
            services.save_rule(request, values, rule)
        from dashboards.services import work_data

        return Response(work_data(), status=201 if rule is None else 200)


class AdminRuleView(APIView):
    permission_classes = [IsAdmin]

    def put(self, request, rule_id):
        get_scoped_or_404(KpiRule.objects.filter(archived_at__isnull=True), public_id=rule_id)
        data = request.data if isinstance(request.data, dict) else None
        values = services.validate_rule(data)
        if data.get("id") not in (None, "", rule_id):
            raise ValidationError({"id": ["Body id must match the path."]})
        with transaction.atomic():
            rule = KpiRule.objects.select_for_update().get(public_id=rule_id)
            services.save_rule(request, values, rule)
        from dashboards.services import work_data

        return Response(work_data())

    def delete(self, request, rule_id):
        """Archive: versions, candidates and ledger rows stay."""
        with transaction.atomic():
            rule = get_scoped_or_404(
                KpiRule.objects.select_for_update().filter(archived_at__isnull=True),
                public_id=rule_id,
            )
            rule.archived_at, rule.enabled = timezone.now(), False
            rule.save(update_fields=["archived_at", "enabled", "updated_at"])
            services._audit(request, "kpi.rule_archived", "kpi_rule", rule.public_id, {})
        from dashboards.services import work_data

        return Response(work_data())


# --- candidates ---


class AdminCandidatesView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        params, errors = request.query_params, {}
        month = services.parse_month(params.get("month"), errors)
        status = params.get("status")
        if status and status not in ("pending", "approved", "rejected"):
            errors["status"] = ["Must be pending, approved or rejected."]
        if errors:
            raise ValidationError(errors)
        rows = _month_filter(services.candidates_qs(), month, "event_date")
        if status:
            rows = rows.filter(status=status)
        if params.get("employeeId"):
            rows = rows.filter(employee__employee_code=params["employeeId"])
        return Response([services.candidate_dto(c) for c in rows])


class MyCandidatesView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        errors = {}
        month = services.parse_month(request.query_params.get("month"), errors)
        if errors:
            raise ValidationError(errors)
        rows = services.candidates_qs().filter(employee__user=request.user)
        return Response(
            [services.candidate_dto(c) for c in _month_filter(rows, month, "event_date")]
        )


class CandidateDecisionView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, candidate_id):
        candidate = services.decide(request, candidate_id, request.data)
        return Response(services.candidate_dto(candidate))


# --- points ---


class ManualPointsView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request):
        key = (request.headers.get("Idempotency-Key") or "").strip()
        if not 1 <= len(key) <= 100:
            raise ContractError(
                422,
                "validation",
                message="An Idempotency-Key header (1-100 characters) is required.",
                details={"Idempotency-Key": ["Required, 1-100 characters."]},
            )
        value = services.validate_manual(request.data)
        services.add_manual(request, value, key)
        from dashboards.services import work_data

        return Response(work_data(), status=201)


def _points_response(request, employee):
    errors = {}
    month = services.parse_month(request.query_params.get("month"), errors)
    if errors:
        raise ValidationError(errors)
    rows = services.points_qs().filter(employee=employee)
    return Response([services.point_dto(p) for p in _month_filter(rows, month, "entry_date")])


class EmployeePointsView(APIView):
    """A: any company employee. E: own ID only; another ID gives 404."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request, employee_id):
        qs = Employee.objects.all()
        if request.user.role != "admin":
            qs = qs.filter(user=request.user)
        return _points_response(request, get_scoped_or_404(qs, employee_code=employee_id))


class MyPointsView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        employee = Employee.objects.filter(user=request.user).first()
        if employee is None:
            raise NotFound()
        return _points_response(request, employee)


class KpiLeaderboardView(APIView):
    """Public identities and applied-ledger totals only."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        if period not in ("weekly", "monthly", "all"):
            raise ValidationError({"period": ["Must be weekly, monthly or all."]})
        return Response(services.kpi_leaderboard(period))
