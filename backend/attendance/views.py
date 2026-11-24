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
from attendance.models import (
    AttendanceCorrection,
    AttendancePunch,
    AttendanceRecord,
    LeaveRequest,
    OvertimeEntry,
    StellarSyncState,
    SyncRun,
)
from attendance.policy import (
    business_today,
    business_tz,
    effective_status,
    is_late,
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
    if record.source and record.source in ("admin_edit", "fingerprint"):
        body["source"] = record.source
    if record.source == "admin_edit":
        body["editReason"] = record.edit_reason
        if record.edited_by:
            body["editedBy"] = record.edited_by.full_name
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


# --- Stellar RAMS Fingerprint & Attendance Corrections ---


def correction_dto(correction: AttendanceCorrection) -> dict:
    emp = correction.employee
    user = emp.user
    dept = emp.department
    return {
        "id": correction.public_id,
        "employeeId": emp.employee_code,
        "employeeName": user.full_name,
        "department": dept.name if dept else "",
        "workDate": correction.work_date.isoformat(),
        "field": correction.field,
        "oldTime": correction.old_time.strftime("%H:%M") if correction.old_time else None,
        "newTime": correction.new_time.strftime("%H:%M") if correction.new_time else None,
        "reason": correction.reason,
        "status": correction.status,
        "requestedAt": correction.created_at.isoformat(),
        "decidedBy": correction.decided_by.full_name if correction.decided_by else None,
        "decidedAt": correction.decided_at.isoformat() if correction.decided_at else None,
        "decisionReason": correction.decision_reason,
    }


class AdminFingerprintEmployeesView(APIView):
    """GET /api/v1/admin/fingerprint/employees: roster with RAMS username, status, last punch."""

    permission_classes = [IsAdmin]

    def get(self, request):

        employees = (
            Employee.objects.filter(company=request.user.company)
            .select_related("user", "department", "job_role")
            .order_by("employee_code")
        )

        # Latest punch per employee
        punches = AttendancePunch.objects.filter(employee__isnull=False).order_by(
            "employee_id", "-punched_at"
        )
        latest_punch_map = {}
        for p in punches:
            if p.employee_id not in latest_punch_map:
                latest_punch_map[p.employee_id] = p.punched_at.isoformat()

        result = []
        for emp in employees:
            result.append(
                {
                    "id": emp.employee_code,
                    "name": emp.user.full_name,
                    "department": emp.department.name if emp.department else "",
                    "role": emp.job_role.name if emp.job_role else "",
                    "rams_username": emp.rams_username,
                    "fingerprint_status": emp.fingerprint_status,
                    "last_punch": latest_punch_map.get(emp.pk),
                }
            )
        return Response(result)


class AdminFingerprintLinkView(APIView):
    """POST /api/v1/admin/fingerprint/link: map employee to RAMS username and link past punches."""

    permission_classes = [IsAdmin]

    def post(self, request):
        from attendance.sync import link_employee_rams_username

        data = request.data if isinstance(request.data, dict) else {}
        employee_id = data.get("employee_id")
        rams_username = str(data.get("rams_username", "")).strip()

        if not employee_id or not rams_username:
            raise ValidationError(
                {"non_field_errors": ["employee_id and rams_username are required."]}
            )

        employee = get_scoped_or_404(
            Employee.objects.select_related("user"), employee_code=employee_id
        )
        employee = link_employee_rams_username(request.user.company, employee, rams_username)
        linked_count = getattr(employee, "linked_punches", 0)

        record_audit(
            request,
            action="fingerprint.link",
            subject_type="employee",
            subject_public_id=employee.employee_code,
            metadata={"rams_username": rams_username, "linked_punches": linked_count},
        )

        return Response(
            {
                "status": "ok",
                "linked_punches": linked_count,
                "fingerprint_status": employee.fingerprint_status,
                "rams_username": employee.rams_username,
            }
        )


class AdminFingerprintAddToMachineView(APIView):
    """POST /api/v1/admin/fingerprint/add-to-machine: push user profile to machine."""

    permission_classes = [IsAdmin]

    def post(self, request):
        from attendance.stellar import StellarClient

        data = request.data if isinstance(request.data, dict) else {}
        employee_id = data.get("employee_id")
        if not employee_id:
            raise ValidationError({"employee_id": ["employee_id is required."]})

        employee = get_scoped_or_404(Employee, employee_code=employee_id)
        if not employee.rams_username:
            raise ValidationError(
                {"rams_username": ["Employee must be linked to a RAMS username first."]}
            )

        client = StellarClient()
        res = client.add_user(employee.rams_username)
        if res.get("status") == "error" and res.get("error") != "credentials_not_configured":
            return Response(res, status=400)

        if employee.fingerprint_status == "not_linked":
            employee.fingerprint_status = "added_to_machine"
            employee.save(update_fields=["fingerprint_status"])

        record_audit(
            request,
            action="fingerprint.add_to_machine",
            subject_type="employee",
            subject_public_id=employee.employee_code,
            metadata={"rams_username": employee.rams_username},
        )

        return Response(
            {
                "status": "ok",
                "message": "Employee pushed to machine.",
                "fingerprint_status": employee.fingerprint_status,
            }
        )


class AdminFingerprintRemoveFromMachineView(APIView):
    """POST /api/v1/admin/fingerprint/remove-from-machine: offboard user from machine."""

    permission_classes = [IsAdmin]

    def post(self, request):
        from attendance.stellar import StellarClient

        data = request.data if isinstance(request.data, dict) else {}
        employee_id = data.get("employee_id")
        if not employee_id:
            raise ValidationError({"employee_id": ["employee_id is required."]})

        employee = get_scoped_or_404(Employee, employee_code=employee_id)
        client = StellarClient()
        if employee.rams_username:
            client.remove_user_from_device(employee.rams_username)

        employee.fingerprint_status = "not_linked"
        employee.save(update_fields=["fingerprint_status"])

        record_audit(
            request,
            action="fingerprint.remove_from_machine",
            subject_type="employee",
            subject_public_id=employee.employee_code,
            metadata={"rams_username": employee.rams_username},
        )

        return Response(
            {
                "status": "ok",
                "message": "Employee removed from machine.",
                "fingerprint_status": "not_linked",
            }
        )


def find_best_employee_match(name_on_machine: str, employees: list) -> dict | None:
    """Find closest employee by name using exact, substring, or Levenshtein/difflib ratio."""
    import difflib

    if not name_on_machine or not name_on_machine.strip():
        return None
    cleaned = name_on_machine.strip().lower()
    best_emp = None
    best_score = 0.0

    for emp in employees:
        full_name = (emp.user.full_name or "").strip().lower()
        if not full_name:
            continue
        if cleaned == full_name:
            score = 1.0
        elif cleaned in full_name or full_name in cleaned:
            score = 0.85
        else:
            score = difflib.SequenceMatcher(None, cleaned, full_name).ratio()

        if score > best_score:
            best_score = score
            best_emp = emp

    if best_emp and best_score >= 0.55:
        return {
            "id": best_emp.employee_code,
            "name": best_emp.user.full_name,
            "department": best_emp.department.name if best_emp.department else "",
            "score": round(best_score, 2),
        }
    return None


class AdminFingerprintUnmatchedView(APIView):
    """GET /api/v1/admin/fingerprint/unmatched: grouped unmatched punches with suggestions."""

    permission_classes = [IsAdmin]

    def get(self, request):
        company = request.user.company
        unmatched_punches = AttendancePunch.objects.filter(
            company=company, employee__isnull=True
        ).order_by("-punched_at")[:500]

        employees = list(
            Employee.objects.filter(company=company)
            .select_related("user", "department")
            .order_by("employee_code")
        )

        groups: dict[str, dict] = {}
        for p in unmatched_punches:
            reg_id = p.provider_person_id
            if reg_id not in groups:
                raw = p.raw_payload if isinstance(p.raw_payload, dict) else {}
                user_name = str(raw.get("user_name") or raw.get("name") or "").strip()
                dept = str(raw.get("department") or raw.get("dept_name") or "").strip()
                groups[reg_id] = {
                    "id": p.pk,
                    "registration_id": reg_id,
                    "rams_username": reg_id,
                    "user_name": user_name,
                    "department": dept,
                    "punch_count": 0,
                    "last_punch": p.punched_at.isoformat(),
                    "punched_at": p.punched_at.isoformat(),
                    "device_id": p.provider_device_id,
                }
            groups[reg_id]["punch_count"] += 1
            if not groups[reg_id]["user_name"]:
                raw = p.raw_payload if isinstance(p.raw_payload, dict) else {}
                val = raw.get("user_name") or raw.get("name") or ""
                groups[reg_id]["user_name"] = str(val).strip()
            if not groups[reg_id]["department"]:
                raw = p.raw_payload if isinstance(p.raw_payload, dict) else {}
                val = raw.get("department") or raw.get("dept_name") or ""
                groups[reg_id]["department"] = str(val).strip()

        result = []
        for group in groups.values():
            group["suggested_employee"] = find_best_employee_match(group["user_name"], employees)
            result.append(group)

        return Response(result)


class AdminFingerprintSyncNowView(APIView):
    """POST /api/v1/admin/fingerprint/sync-now: immediate pull sync."""

    permission_classes = [IsAdmin]

    def post(self, request):
        from attendance.sync import sync_fingerprints_for_company

        res = sync_fingerprints_for_company(request.user.company)
        return Response(res)


class AdminFingerprintStatusView(APIView):
    """GET /api/v1/admin/fingerprint/status: sync health and device connectivity."""

    permission_classes = [IsAdmin]

    def get(self, request):
        from attendance.stellar import StellarClient

        state = StellarSyncState.all_companies.filter(company=request.user.company).first()
        client = StellarClient()
        configured = client.is_configured()
        devices = []
        if configured:
            dev_res = client.fetch_device_detail()
            if dev_res.get("status") == "success":
                devices = dev_res.get("devices", [])

        return Response(
            {
                "configured": configured,
                "last_sync": state.last_success_at.isoformat()
                if state and state.last_success_at
                else None,
                "last_error": state.last_error if state else "",
                "devices": devices,
                "device_ids": client.device_ids,
            }
        )


class AdminAttendanceEditView(APIView):
    """PATCH /api/v1/admin/attendance/<id>/<date>: manual edit with audit trail."""

    permission_classes = [IsAdmin]

    def patch(self, request, employee_id, work_date):
        from attendance.models import AttendanceCorrection

        data = request.data if isinstance(request.data, dict) else {}
        reason = str(data.get("reason", "")).strip()
        if not reason:
            return Response(
                {
                    "error": "reason_required",
                    "message": "Reason is mandatory for attendance edits.",
                },
                status=400,
            )

        employee = get_scoped_or_404(
            Employee.objects.select_related("user", "department"), employee_code=employee_id
        )
        try:
            target_date = dt.date.fromisoformat(work_date)
        except ValueError as err:
            raise ValidationError({"date": ["Invalid date format (YYYY-MM-DD)."]}) from err

        login_str = data.get("login_time")
        logout_str = data.get("logout_time")
        if not login_str and not logout_str:
            raise ValidationError({"non_field_errors": ["Provide login_time or logout_time."]})

        record = AttendanceRecord.all_companies.filter(
            company_id=request.user.company_id, employee=employee, work_date=target_date
        ).first()

        old_login = local_time(record.check_in_at) if record and record.check_in_at else None
        old_logout = local_time(record.check_out_at) if record and record.check_out_at else None

        dhaka_tz = business_tz()
        check_in_dt = None
        check_out_dt = None

        if login_str:
            t = dt.time.fromisoformat(login_str)
            check_in_dt = dt.datetime.combine(target_date, t).replace(tzinfo=dhaka_tz)
        elif record and record.check_in_at:
            check_in_dt = record.check_in_at

        if logout_str:
            t = dt.time.fromisoformat(logout_str)
            logout_date = target_date + dt.timedelta(days=1) if t.hour < 4 else target_date
            check_out_dt = dt.datetime.combine(logout_date, t).replace(tzinfo=dhaka_tz)
        elif record and record.check_out_at:
            check_out_dt = record.check_out_at

        if check_in_dt and check_out_dt and check_out_dt <= check_in_dt:
            raise ValidationError({"logout_time": ["Logout time must be after login time."]})

        policy = policy_for(request.user.company_id)
        new_login_time = local_time(check_in_dt) if check_in_dt else None
        is_late_flag = (
            is_late(new_login_time, employee.office_start, policy.grace_minutes)
            if new_login_time
            else False
        )
        new_status = "late" if is_late_flag else "on_time"

        if record is None:
            record = AttendanceRecord.all_companies.create(
                company_id=request.user.company_id,
                employee=employee,
                work_date=target_date,
                check_in_at=check_in_dt,
                check_out_at=check_out_dt,
                status=new_status,
                source="admin_edit",
                edited_by=request.user,
                edit_reason=reason,
            )
        else:
            record.check_in_at = check_in_dt
            record.check_out_at = check_out_dt
            record.status = new_status
            record.source = "admin_edit"
            record.edited_by = request.user
            record.edit_reason = reason
            record.save()

        # Overtime recalculation
        if check_out_dt:
            co_time = local_time(check_out_dt)
            ot_mins = overtime_minutes(employee.office_end, co_time)
            if ot_mins > 0:
                ot_entry = OvertimeEntry.all_companies.filter(
                    company_id=request.user.company_id, attendance_record=record
                ).first()
                if not ot_entry:
                    OvertimeEntry.all_companies.create(
                        company_id=request.user.company_id,
                        public_id=f"ot-{uuid.uuid4().hex[:12]}",
                        employee=employee,
                        attendance_record=record,
                        work_date=target_date,
                        office_end=employee.office_end,
                        check_out=co_time,
                        reason=f"Admin edit: {reason}",
                        status="pending",
                    )
                elif ot_entry.status == "pending":
                    ot_entry.check_out = co_time
                    ot_entry.save(update_fields=["check_out"])

        # Audit correction entry
        AttendanceCorrection.all_companies.create(
            company_id=request.user.company_id,
            public_id=f"cor-{uuid.uuid4().hex[:12]}",
            employee=employee,
            work_date=target_date,
            field="login" if login_str else "logout",
            old_time=old_login if login_str else old_logout,
            new_time=new_login_time if login_str else local_time(check_out_dt),
            reason=reason,
            requested_by=request.user,
            status="admin_edit",
            decided_by=request.user,
            decided_at=timezone.now(),
        )

        record_audit(
            request,
            action="attendance.admin_edit",
            subject_type="employee",
            subject_public_id=employee.employee_code,
            metadata={
                "reason": reason,
                "date": str(target_date),
                "login": login_str,
                "logout": logout_str,
            },
        )

        overtime_by_day = approved_minutes_by_day([employee.pk], target_date, target_date)
        return Response(record_dto(record, employee, policy, overtime_by_day))


class AdminAttendanceCorrectionsView(APIView):
    """GET /api/v1/admin/attendance/corrections: review correction requests."""

    permission_classes = [IsAdmin]

    def get(self, request):
        from attendance.models import AttendanceCorrection

        status_filter = request.query_params.get("status")
        qs = AttendanceCorrection.objects.select_related(
            "employee", "employee__user", "employee__department", "decided_by"
        ).order_by("-created_at")

        if status_filter:
            qs = qs.filter(status=status_filter)

        return Response([correction_dto(c) for c in qs])


class AdminAttendanceCorrectionApproveView(APIView):
    """POST /api/v1/admin/attendance/corrections/<str:correction_id>/approve: accept correction."""

    permission_classes = [IsAdmin]

    def post(self, request, correction_id):
        from attendance.models import AttendanceCorrection
        from notifications.services import notify

        correction = get_scoped_or_404(
            AttendanceCorrection.objects.select_related(
                "employee", "employee__user", "employee__department"
            ),
            public_id=correction_id,
        )
        if correction.status != "pending":
            raise ValidationError(
                {"status": [f"Cannot approve correction with status '{correction.status}'."]}
            )

        employee = correction.employee
        target_date = correction.work_date
        dhaka_tz = business_tz()

        record = AttendanceRecord.all_companies.filter(
            company_id=request.user.company_id, employee=employee, work_date=target_date
        ).first()

        new_dt = dt.datetime.combine(target_date, correction.new_time).replace(tzinfo=dhaka_tz)
        if correction.field == "logout" and correction.new_time.hour < 4:
            new_dt += dt.timedelta(days=1)

        policy = policy_for(request.user.company_id)

        if record is None:
            check_in = new_dt if correction.field == "login" else None
            check_out = new_dt if correction.field == "logout" else None
            is_late_flag = (
                is_late(correction.new_time, employee.office_start, policy.grace_minutes)
                if check_in
                else False
            )
            record = AttendanceRecord.all_companies.create(
                company_id=request.user.company_id,
                employee=employee,
                work_date=target_date,
                check_in_at=check_in,
                check_out_at=check_out,
                status="late" if is_late_flag else "on_time",
                source="admin_edit",
                edited_by=request.user,
                edit_reason=f"Approved correction: {correction.reason}",
            )
        else:
            if correction.field == "login":
                record.check_in_at = new_dt
                is_late_flag = is_late(
                    correction.new_time, employee.office_start, policy.grace_minutes
                )
                record.status = "late" if is_late_flag else "on_time"
            else:
                record.check_out_at = new_dt
            record.source = "admin_edit"
            record.edited_by = request.user
            record.edit_reason = f"Approved correction: {correction.reason}"
            record.save()

        if record.check_out_at:
            co_time = local_time(record.check_out_at)
            ot_mins = overtime_minutes(employee.office_end, co_time)
            if ot_mins > 0:
                ot_entry = OvertimeEntry.all_companies.filter(
                    company_id=request.user.company_id, attendance_record=record
                ).first()
                if not ot_entry:
                    OvertimeEntry.all_companies.create(
                        company_id=request.user.company_id,
                        public_id=f"ot-{uuid.uuid4().hex[:12]}",
                        employee=employee,
                        attendance_record=record,
                        work_date=target_date,
                        office_end=employee.office_end,
                        check_out=co_time,
                        reason=f"Correction: {correction.reason}",
                        status="pending",
                    )
                elif ot_entry.status == "pending":
                    ot_entry.check_out = co_time
                    ot_entry.save(update_fields=["check_out"])

        correction.status = "approved"
        correction.decided_by = request.user
        correction.decided_at = timezone.now()
        correction.save()

        notify(
            company_id=request.user.company_id,
            event_key=f"correction-approved-{correction.public_id}",
            title="Attendance Correction Approved",
            body=(
                f"Your request to correct {correction.field} for "
                f"{correction.work_date} was approved."
            ),
            audience="employee",
            users=[employee.user],
            related=("attendance", correction.public_id),
        )

        record_audit(
            request,
            action="attendance.correction_approved",
            subject_type="attendance_correction",
            subject_public_id=correction.public_id,
            metadata={"field": correction.field, "new_time": correction.new_time.strftime("%H:%M")},
        )

        return Response(correction_dto(correction))


class AdminAttendanceCorrectionRejectView(APIView):
    """POST /api/v1/admin/attendance/corrections/<str:correction_id>/reject: decline correction."""

    permission_classes = [IsAdmin]

    def post(self, request, correction_id):
        from attendance.models import AttendanceCorrection
        from notifications.services import notify

        correction = get_scoped_or_404(
            AttendanceCorrection.objects.select_related(
                "employee", "employee__user", "employee__department"
            ),
            public_id=correction_id,
        )
        if correction.status != "pending":
            raise ValidationError(
                {"status": [f"Cannot reject correction with status '{correction.status}'."]}
            )

        data = request.data if isinstance(request.data, dict) else {}
        reason = str(data.get("reason", "")).strip()

        correction.status = "rejected"
        correction.decision_reason = reason
        correction.decided_by = request.user
        correction.decided_at = timezone.now()
        correction.save()

        if reason:
            body_msg = (
                f"Your request to correct {correction.field} for "
                f"{correction.work_date} was rejected: {reason}"
            )
        else:
            body_msg = (
                f"Your request to correct {correction.field} for "
                f"{correction.work_date} was rejected."
            )
        notify(
            company_id=request.user.company_id,
            event_key=f"correction-rejected-{correction.public_id}",
            title="Attendance Correction Rejected",
            body=body_msg,
            audience="employee",
            users=[correction.employee.user],
            related=("attendance", correction.public_id),
        )

        record_audit(
            request,
            action="attendance.correction_rejected",
            subject_type="attendance_correction",
            subject_public_id=correction.public_id,
            metadata={"reason": reason},
        )

        return Response(correction_dto(correction))


class MyAttendanceCorrectionsView(APIView):
    """GET/POST /api/v1/me/attendance/corrections: employee submits and tracks own corrections."""

    permission_classes = [IsEmployee]

    def get(self, request):
        from attendance.models import AttendanceCorrection

        employee = Employee.objects.filter(user=request.user).first()
        if employee is None:
            raise ContractError(404, "not_found")

        corrections = (
            AttendanceCorrection.objects.filter(employee=employee)
            .select_related("employee", "employee__user", "employee__department")
            .order_by("-created_at")
        )
        return Response([correction_dto(c) for c in corrections])

    def post(self, request):
        from attendance.models import AttendanceCorrection

        employee = Employee.objects.filter(user=request.user).first()
        if employee is None:
            raise ContractError(404, "not_found")

        data = request.data if isinstance(request.data, dict) else {}
        reason = str(data.get("reason", "")).strip()
        if not reason:
            raise ValidationError(
                {"reason": ["Reason is mandatory for attendance correction requests."]}
            )

        field_name = str(data.get("field", "")).strip().lower()
        if field_name not in ("login", "logout"):
            raise ValidationError({"field": ["Field must be 'login' or 'logout'."]})

        date_val = data.get("date")
        try:
            work_date = dt.date.fromisoformat(str(date_val).strip())
        except Exception as err:
            raise ValidationError({"date": ["Valid date (YYYY-MM-DD) is required."]}) from err

        new_time_val = data.get("new_time")
        try:
            new_time = dt.time.fromisoformat(str(new_time_val).strip())
        except Exception as err:
            raise ValidationError({"new_time": ["Valid time (HH:MM) is required."]}) from err

        record = AttendanceRecord.all_companies.filter(
            company_id=request.user.company_id, employee=employee, work_date=work_date
        ).first()
        old_time = None
        if record:
            old_time = local_time(
                record.check_in_at if field_name == "login" else record.check_out_at
            )

        correction = AttendanceCorrection.objects.create(
            public_id=f"cor-{uuid.uuid4().hex[:12]}",
            company_id=request.user.company_id,
            employee=employee,
            work_date=work_date,
            field=field_name,
            old_time=old_time,
            new_time=new_time,
            reason=reason,
            requested_by=request.user,
            status="pending",
        )

        record_audit(
            request,
            action="attendance.correction_requested",
            subject_type="attendance_correction",
            subject_public_id=correction.public_id,
            metadata={"field": field_name, "date": work_date.isoformat()},
        )

        return Response(correction_dto(correction), status=201)
