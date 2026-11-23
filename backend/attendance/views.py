"""Attendance calendars and overtime (B4a).

Contract endpoints: /employees/{id}/attendance, /me/attendance, /admin/attendance,
/admin/overtime/decision. Supplemental (no ApiClient method yet): POST/GET /me/overtime and
GET /admin/overtime.
"""

import calendar
import datetime as dt
import math
import re
import uuid
from collections import defaultdict

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance import leave
from attendance.leave import approved_leave, leave_by_day, leave_dto
from attendance.models import AttendanceRecord, LeaveRequest, OvertimeEntry, SyncRun
from attendance.policy import (
    business_today,
    effective_status,
    local_time,
    overtime_minutes,
    overtime_points,
    policy_for,
)
from attendance.sync_queue import enqueue_sync
from core.access import (
    IsAdmin,
    IsEmployee,
    IsFullyAuthenticated,
    get_owned_or_404,
    get_scoped_or_404,
)
from core.audit import record_audit
from core.errors import ContractError
from people.models import Employee

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
PAGE_SIZE = 10


# --- helpers ---


def parse_month(value) -> tuple[str, dt.date, dt.date]:
    if not isinstance(value, str) or not MONTH_RE.match(value):
        raise ValidationError({"month": ["Use a real month (YYYY-MM)."]})
    year, month = int(value[:4]), int(value[5:])
    last = calendar.monthrange(year, month)[1]
    return value, dt.date(year, month, 1), dt.date(year, month, last)


def hhmm(value) -> str:
    return value.strftime("%H:%M")


def approved_minutes_by_day(employee_ids, first, last) -> dict:
    totals: dict = defaultdict(int)
    rows = OvertimeEntry.objects.filter(
        employee_id__in=list(employee_ids), status="approved", work_date__range=(first, last)
    )
    for row in rows:
        totals[(row.employee_id, row.work_date)] += overtime_minutes(row.office_end, row.check_out)
    return totals


def record_dto(record, employee, policy, overtime_by_day, on_leave=None) -> dict:
    """Approved PL overlays the day as "leave"; raw check-in/out stay unchanged."""
    body = {
        "employeeId": employee.employee_code,
        "date": record.work_date.isoformat(),
        "status": "leave" if on_leave else effective_status(record, employee, policy),
    }
    if on_leave:
        body["leaveRequestId"] = on_leave
    check_in, check_out = local_time(record.check_in_at), local_time(record.check_out_at)
    if check_in:
        body["checkIn"] = hhmm(check_in)
    if check_out:
        body["checkOut"] = hhmm(check_out)
    minutes = overtime_by_day.get((employee.pk, record.work_date), 0)
    if minutes:
        body["overtimeMinutes"] = minutes
    return body


def records_for(employees, first, last) -> list[dict]:
    """Recorded days only: missing history is not turned into absences."""
    if not employees:
        return []
    by_pk = {e.pk: e for e in employees}
    policy = policy_for(employees[0].company_id)
    overtime = approved_minutes_by_day(by_pk, first, last)
    covered = leave_by_day(approved_leave(by_pk, first, last))
    rows = AttendanceRecord.objects.filter(
        employee_id__in=list(by_pk), work_date__range=(first, last)
    ).order_by("work_date", "employee_id")
    return [
        record_dto(
            r, by_pk[r.employee_id], policy, overtime, covered.get((r.employee_id, r.work_date))
        )
        for r in rows
    ]


def today_statuses(employees) -> dict[int, str]:
    """Employee pk -> today's AttendanceStatus, for Employee.todayStatus."""
    employees = list(employees)
    if not employees:
        return {}
    policy = policy_for(employees[0].company_id)
    by_pk = {e.pk: e for e in employees}
    today = business_today()
    rows = AttendanceRecord.all_companies.filter(
        company_id=employees[0].company_id, employee_id__in=list(by_pk), work_date=today
    )
    result = {}
    for leave_row in approved_leave(by_pk, today, today):
        result[leave_row.employee_id] = "leave"
    for row in rows:
        if row.employee_id in result:
            continue
        status = effective_status(row, by_pk[row.employee_id], policy)
        if status != "weekly_off":
            result[row.employee_id] = status
    return result


def overtime_dto(entry) -> dict:
    body = {
        "id": entry.public_id,
        "employeeId": entry.employee.employee_code,
        "date": entry.work_date.isoformat(),
        "officeEnd": hhmm(entry.office_end),
        "checkOut": hhmm(entry.check_out),
        "reason": entry.reason,
        "status": entry.status,
        "awarded": entry.awarded,
    }
    if entry.proposed_points is not None:
        body["proposedPoints"] = entry.proposed_points
    if entry.kpi_status:
        body["kpiStatus"] = entry.kpi_status
    return body


def overtime_list(queryset) -> list[dict]:
    rows = queryset.select_related("employee").order_by("-work_date", "public_id")
    return [overtime_dto(r) for r in rows]


# --- attendance ---


class EmployeeAttendanceView(APIView):
    """attendance.listForEmployee: admin, or the employee themself (others -> 404)."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request, employee_id):
        _, first, last = parse_month(request.query_params.get("month"))
        employee = get_owned_or_404(
            request, Employee, owner_field="user", employee_code=employee_id
        )
        return Response(records_for([employee], first, last))


class MyAttendanceView(APIView):
    """calendar.mine: any month, past ones too."""

    permission_classes = [IsEmployee]

    def get(self, request):
        month, first, last = parse_month(request.query_params.get("month"))
        employee = Employee.objects.filter(user=request.user).first()
        if employee is None:
            raise ContractError(404, "not_found")
        return Response(
            {
                "month": month,
                "records": records_for([employee], first, last),
                "leave": [leave_dto(x) for x in approved_leave([employee.pk], first, last)],
                "availableFrom": employee.joining_date.isoformat(),
            }
        )


class AdminAttendanceView(APIView):
    """calendar.list: one month object holding a 10-employee roster slice, sorted by name."""

    permission_classes = [IsAdmin]

    def get(self, request):
        params = request.query_params
        month, first, last = parse_month(params.get("month"))
        page_raw = params.get("page", "1")
        if not re.fullmatch(r"\d+", page_raw or "") or int(page_raw) < 1:
            raise ValidationError({"page": ["Use a positive whole number."]})

        roster = Employee.objects.select_related("user", "department")
        if params.get("departmentId"):
            roster = roster.filter(department__public_id=params["departmentId"])
        search = (params.get("search") or "").strip()
        if search:
            roster = roster.filter(
                Q(user__full_name__icontains=search) | Q(employee_code__icontains=search)
            )
        roster = roster.order_by("user__full_name", "employee_code")
        total = roster.count()
        page = min(int(page_raw), max(1, math.ceil(total / PAGE_SIZE)))
        employees = list(roster[(page - 1) * PAGE_SIZE : page * PAGE_SIZE])
        month_body = {
            "month": month,
            "records": records_for(employees, first, last),
            "leave": [leave_dto(x) for x in approved_leave([e.pk for e in employees], first, last)],
            "employees": [
                {
                    "id": e.employee_code,
                    "fullName": e.user.full_name,
                    "departmentId": e.department.public_id,
                    "avatarTone": e.user.avatar_tone,
                    "weeklyOff": list(e.weekly_off),
                    "joiningDate": e.joining_date.isoformat(),
                    "officeStart": hhmm(e.office_start),
                }
                for e in employees
            ],
        }
        return Response(
            {"items": [month_body], "total": total, "page": page, "pageSize": PAGE_SIZE}
        )


# --- queued provider sync (supplemental contract routes) ---


def _stellar_account() -> str:
    """The account saved in Settings, else the server's STELLAR_ACCOUNT."""
    from core.models import CompanySettings

    row = CompanySettings.objects.only("stellar_account").first()
    return (row.stellar_account if row else "") or getattr(settings, "STELLAR_ACCOUNT", "")


class SyncStartView(APIView):
    """work.execute:sync: 202 receipt; the fake import runs in `run_jobs`."""

    permission_classes = [IsAdmin]

    def post(self, request):
        key = request.META.get("HTTP_IDEMPOTENCY_KEY", "").strip()[:100]
        run = enqueue_sync(
            request.user.company,
            actor=request.user,
            account=_stellar_account(),
            request_key=key,
        )
        return Response({"id": run.public_id, "status": run.status}, status=202)


class SyncStatusView(APIView):
    """Poll a queued sync. GET never triggers provider work."""

    permission_classes = [IsAdmin]

    def get(self, request):
        sync_id = (request.query_params.get("id") or "").strip()
        if not sync_id:
            raise ValidationError({"id": ["A sync id is required."]})
        run = get_scoped_or_404(SyncRun, public_id=sync_id)
        last = (
            SyncRun.objects.filter(status="succeeded", finished_at__isnull=False)
            .order_by("-finished_at")
            .first()
        )
        body = {
            "id": run.public_id,
            "status": run.status,
            "lastSyncAt": last.finished_at.isoformat() if last else None,
            "inserted": run.inserted_count,
            "duplicates": run.duplicate_count,
            "unmapped": run.unmapped_count,
        }
        if run.status == "failed" and run.safe_error_code:
            body["error"] = run.safe_error_code
        return Response(body)


# --- overtime ---


class MyOvertimeView(APIView):
    """Supplemental: an employee asks for the time after office end on a recorded day."""

    permission_classes = [IsEmployee]

    def get(self, request):
        return Response(overtime_list(OvertimeEntry.objects.filter(employee__user=request.user)))

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        errors: dict[str, list[str]] = {}
        unknown = sorted(set(data) - {"date", "reason"})
        for key in unknown:
            errors[key] = ["This field is not allowed."]
        try:
            work_date = dt.date.fromisoformat(data.get("date", ""))
        except (TypeError, ValueError):
            work_date = None
            errors["date"] = ["Use a real date (YYYY-MM-DD)."]
        reason = data.get("reason")
        reason = reason.strip() if isinstance(reason, str) else ""
        if not 1 <= len(reason) <= 1000:
            errors["reason"] = ["Give a reason (1-1000 characters)."]
        if work_date and work_date > business_today():
            errors["date"] = ["Overtime can only be requested for a past or current day."]
        if errors:
            raise ValidationError(errors)

        employee = Employee.objects.filter(user=request.user).first()
        if employee is None:
            raise ContractError(404, "not_found")
        record = AttendanceRecord.objects.filter(employee=employee, work_date=work_date).first()
        check_out = local_time(record.check_out_at) if record else None
        if check_out is None or overtime_minutes(employee.office_end, check_out) <= 0:
            raise ValidationError({"date": ["No check-out after office end on this day."]})
        if OvertimeEntry.objects.filter(attendance_record=record).exists():
            raise ContractError(
                409, "conflict", message="Overtime for this day was already requested."
            )
        with transaction.atomic():
            from payroll.services import lock_months

            lock_months(work_date, work_date)
            entry = OvertimeEntry.objects.create(
                public_id=f"ot-{uuid.uuid4().hex[:12]}",
                employee=employee,
                attendance_record=record,
                work_date=work_date,
                office_end=employee.office_end,
                check_out=check_out,
                reason=reason,
            )
            record_audit(
                request,
                action="overtime.requested",
                subject_type="overtime",
                subject_public_id=entry.public_id,
            )
        entry.employee = employee
        return Response(overtime_dto(entry), status=201)


class AdminOvertimeListView(APIView):
    """Supplemental until WorkData (B11): every overtime entry of the company."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(overtime_list(OvertimeEntry.objects.all()))


def _notify_overtime(row, status: str) -> None:
    """Tell the employee about the decision unless Settings -> Notifications turned it off."""
    from notifications.services import enabled, notify

    user = row.employee.user
    if not user.is_active or not enabled(row.company_id, "overtime"):
        return
    notify(
        company_id=row.company_id,
        event_key=f"overtime:{row.public_id}:{status}",
        title="Overtime approved" if status == "approved" else "Overtime not approved",
        body=f"Overtime on {row.work_date.isoformat()} was {status}.",
        audience="employee",
        users=[user],
        related=("overtime", row.public_id),
    )


class AdminOvertimeDecisionView(APIView):
    """work.execute overtime: approve/reject the time, all-or-nothing.

    Approval sets proposedPoints (full hours per employee/day, max 3) and kpiStatus "pending";
    no points are applied here. Rows already decided stay unchanged.
    Returns WorkData after the transaction.
    """

    permission_classes = [IsAdmin]

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        ids, status = data.get("ids"), data.get("status")
        errors: dict[str, list[str]] = {}
        for key in sorted(set(data) - {"ids", "status"}):
            errors[key] = ["This field is not allowed."]
        if (
            not isinstance(ids, list)
            or not ids
            or not all(isinstance(i, str) for i in ids)
            or len(set(ids)) != len(ids)
        ):
            errors["ids"] = ["Give one or more distinct overtime IDs."]
        if status not in ("approved", "rejected"):
            errors["status"] = ["Must be approved or rejected."]
        if errors:
            raise ValidationError(errors)

        with transaction.atomic():
            from core.models import Company
            from payroll.services import lock_months

            Company.objects.select_for_update().get(pk=request.user.company_id)
            pending_dates = list(
                OvertimeEntry.objects.filter(public_id__in=ids, status="pending").values_list(
                    "work_date", flat=True
                )
            )
            if pending_dates:
                lock_months(min(pending_dates), max(pending_dates))
            rows = list(
                OvertimeEntry.objects.select_for_update().filter(public_id__in=ids).order_by("pk")
            )
            if len(rows) != len(ids):
                raise ValidationError(
                    {"ids": ["Every ID must be an overtime entry of this company."]}
                )
            now = timezone.now()
            for row in rows:
                if row.status != "pending":
                    continue  # a decided row stays unchanged
                if status == "approved":
                    already = sum(
                        overtime_minutes(o.office_end, o.check_out)
                        for o in OvertimeEntry.objects.filter(
                            employee_id=row.employee_id, work_date=row.work_date, status="approved"
                        )
                    )
                    minutes = overtime_minutes(row.office_end, row.check_out)
                    row.proposed_points = overtime_points(minutes, already)
                    row.kpi_status = "pending"
                row.status, row.decided_by, row.decided_at = status, request.user, now
                row.save()
                if status == "approved":
                    from kpi.services import queue_overtime

                    queue_overtime(row)  # KPI candidate only; points wait for approval
                _notify_overtime(row, status)
                record_audit(
                    request,
                    action=f"overtime.{status}",
                    subject_type="overtime",
                    subject_public_id=row.public_id,
                    metadata={"proposedPoints": row.proposed_points},
                )
        from dashboards.services import work_data

        return Response(work_data())


# --- paid leave ---


class MyLeaveView(APIView):
    """leave.mine (newest first) and leave.apply (owner derived from the session)."""

    permission_classes = [IsEmployee]

    def get(self, request):
        rows = (
            LeaveRequest.objects.filter(employee__user=request.user)
            .select_related("employee", "decided_by")
            .order_by("-requested_at", "public_id")
        )
        return Response([leave_dto(r) for r in rows])

    def post(self, request):
        values = leave.validate_input(request.data)
        employee = Employee.objects.filter(user=request.user).first()
        if employee is None:
            raise ContractError(404, "not_found")
        created = leave.apply(request, employee, values)
        return Response(leave_dto(created), status=201)


class AdminLeaveView(APIView):
    """leave.list: optional month (intersection), employeeId and status filters."""

    permission_classes = [IsAdmin]

    def get(self, request):
        params = request.query_params
        rows = LeaveRequest.objects.select_related("employee", "decided_by")
        if params.get("month"):
            _, first, last = parse_month(params["month"])
            rows = rows.filter(from_date__lte=last, to_date__gte=first)
        if params.get("employeeId"):
            rows = rows.filter(employee__employee_code=params["employeeId"])
        if params.get("status"):
            if params["status"] not in ("pending", "approved", "rejected"):
                raise ValidationError({"status": ["Must be pending, approved or rejected."]})
            rows = rows.filter(status=params["status"])
        return Response([leave_dto(r) for r in rows.order_by("-requested_at", "public_id")])


class AdminLeaveDecisionView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, leave_id):
        target = get_scoped_or_404(
            LeaveRequest.objects.select_related("employee"), public_id=leave_id
        )
        values = leave.validate_decision(request.data)
        decided = leave.decide(request, target, values)
        return Response(
            leave_dto(
                LeaveRequest.objects.select_related("employee", "decided_by").get(pk=decided.pk)
            )
        )
