"""Tasks (B5). Employees own their tasks; admins can only read.

Contract: GET/POST /me/tasks, PATCH /me/tasks/{id}/date, PATCH /me/tasks/{id}/status.
Supplemental: PATCH /me/tasks/{id} (edit), DELETE /me/tasks/{id}, GET /admin/tasks (read-only;
any admin write there is 403).
"""

import datetime as dt
import re
import uuid

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.leave import iso_utc
from attendance.policy import business_today, business_tz
from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from core.errors import ContractError
from notifications.services import notify
from people.models import Employee
from tasks.due import compute_due_at, format_duration
from tasks.models import PRIORITIES, STATUSES, Task, TaskEvent

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


# --- wire shape and validation ---


def task_dto(task: Task) -> dict:
    emp = task.employee
    created_by_user = task.created_by
    body = {
        "id": task.public_id,
        "employeeId": emp.employee_code,
        "employeeName": emp.user.full_name if hasattr(emp, "user") else "",
        "title": task.title,
        "client": task.client,
        "priority": task.priority,
        "status": task.status,
        "due": task.due_date.isoformat() if task.due_date else "",
        "originalDue": task.original_due.isoformat() if task.original_due else "",
        "createdBy": _created_by(task),
        "createdByName": created_by_user.full_name or created_by_user.username,
        "createdAt": iso_utc(task.created_at),
        "updatedAt": iso_utc(task.updated_at),
        # Additive Istiak AI fields
        "estimatedMinutes": task.estimated_minutes,
        "estimatedLabel": format_duration(task.estimated_minutes, emp.working_hours)
        if task.estimated_minutes
        else None,
        "estimateReason": task.estimate_reason,
        "startedAt": iso_utc(task.started_at) if task.started_at else None,
        "dueAt": iso_utc(task.due_at) if task.due_at else None,
        "source": task.source or "manual",
        "originalText": task.original_text,
        "declinedAt": iso_utc(task.declined_at) if task.declined_at else None,
        "declinedBy": (task.declined_by.full_name or task.declined_by.username)
        if task.declined_by
        else None,
        "declineReason": task.decline_reason,
        "faceToFaceConfirmed": task.face_to_face_confirmed,
        "isSelfCreated": task.created_by_id == emp.user_id,
    }
    if task.completed_date:
        body["completed"] = task.completed_date.isoformat()
    if task.note:
        body["note"] = task.note
    if task.due_time:
        body["dueTime"] = task.due_time.strftime("%H:%M")
    if task.legacy_assigned_by:
        body["assignedBy"] = task.legacy_assigned_by
        body["legacyAssignedBy"] = task.legacy_assigned_by
    elif task.created_by_id != emp.user_id:
        body["assignedBy"] = created_by_user.full_name or created_by_user.username
    return body


def _created_by(task: Task) -> str:
    if task.created_by_id == task.employee.user_id:
        return task.employee.employee_code
    return task.created_by.username


def _date(value, field, errors):
    if not isinstance(value, str) or not DATE_RE.match(value):
        errors[field] = ["Use a real date (YYYY-MM-DD)."]
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        errors[field] = ["Use a real date (YYYY-MM-DD)."]
        return None


def _text(data, key, errors, *, max_length, required=False):
    value = data.get(key, "")
    if value is None:
        value = ""
    if not isinstance(value, str):
        errors[key] = ["Must be text."]
        return ""
    value = value.strip()
    if required and not value:
        errors[key] = ["This field is required."]
    elif len(value) > max_length:
        errors[key] = [f"Use at most {max_length} characters."]
    return value


def _reject_unknown(data, allowed, errors):
    for key in sorted(set(data) - allowed):
        errors[key] = ["This field is not allowed."]


def _body(request) -> dict:
    return request.data if isinstance(request.data, dict) else {}


def _event(request, task, event_type, before, after, *, key=None):
    TaskEvent.objects.create(
        public_id=f"te-{uuid.uuid4().hex[:12]}",
        task=task,
        employee=task.employee,
        event_key=key or f"{task.public_id}:{event_type}:{uuid.uuid4().hex}",
        event_type=event_type,
        from_state=before,
        to_state=after,
        occurred_at=timezone.now(),
        actor_user=request.user,
    )


def _state(task: Task) -> dict:
    return {
        "status": task.status,
        "due": task.due_date.isoformat() if task.due_date else None,
        "due_at": iso_utc(task.due_at) if task.due_at else None,
        "started_at": iso_utc(task.started_at) if task.started_at else None,
        "completed": task.completed_date.isoformat() if task.completed_date else None,
    }


def _my_employee(request) -> Employee:
    employee = Employee.objects.filter(user=request.user).first()
    if employee is None:
        raise ContractError(404, "not_found")
    return employee


def _my_task(request, task_id) -> Task:
    """Own, not deleted; another employee's task looks exactly like a missing one (404)."""
    return get_scoped_or_404(
        Task.objects.select_related("employee", "created_by").filter(
            employee__user=request.user, deleted_at__isnull=True
        ),
        public_id=task_id,
    )


# --- employee endpoints ---


class MyTasksView(APIView):
    """tasks.mine / tasks.create. Bucket "today" uses the server date; "upcoming" needs a
    strictly future date."""

    permission_classes = [IsEmployee]

    def get(self, request):
        rows = (
            Task.objects.filter(employee__user=request.user, deleted_at__isnull=True)
            .select_related("employee", "created_by")
            .order_by("due_date", "public_id")
        )
        return Response([task_dto(t) for t in rows])

    def post(self, request):
        data, errors = _body(request), {}
        _reject_unknown(data, {"title", "client", "note", "priority", "bucket", "due"}, errors)
        title = _text(data, "title", errors, max_length=150, required=True)
        client = _text(data, "client", errors, max_length=80)
        note = _text(data, "note", errors, max_length=1000)
        priority = data.get("priority")
        if priority not in PRIORITIES:
            errors["priority"] = ["Must be low, medium or high."]
        bucket = data.get("bucket")
        today = business_today()
        due = None
        if bucket == "today":
            due = today
        elif bucket == "upcoming":
            due = _date(data.get("due"), "due", errors)
            if due is not None and due <= today:
                errors["due"] = ["An upcoming task needs a date after today."]
        else:
            errors["bucket"] = ["Must be today or upcoming."]
        if errors:
            raise ValidationError(errors)

        employee = _my_employee(request)
        with transaction.atomic():
            task = Task.objects.create(
                public_id=f"task-{uuid.uuid4().hex[:12]}",
                employee=employee,
                created_by=request.user,
                title=title,
                client=client,
                note=note,
                priority=priority,
                due_date=due,
                original_due=due,
            )
            _event(request, task, "created", {}, _state(task))
        return Response(task_dto(task), status=201)


class MyTaskView(APIView):
    """Supplemental: edit text/priority (PATCH) or delete (DELETE) an own task."""

    permission_classes = [IsEmployee]

    def patch(self, request, task_id):
        task = _my_task(request, task_id)
        data, errors = _body(request), {}
        _reject_unknown(data, {"title", "client", "note", "priority"}, errors)
        if not data:
            errors["title"] = ["Send at least one field to change."]
        changes = {}
        if "title" in data:
            changes["title"] = _text(data, "title", errors, max_length=150, required=True)
        if "client" in data:
            changes["client"] = _text(data, "client", errors, max_length=80)
        if "note" in data:
            changes["note"] = _text(data, "note", errors, max_length=1000)
        if "priority" in data:
            if data["priority"] not in PRIORITIES:
                errors["priority"] = ["Must be low, medium or high."]
            changes["priority"] = data["priority"]
        if errors:
            raise ValidationError(errors)
        with transaction.atomic():
            before = {k: getattr(task, k) for k in changes}
            for key, value in changes.items():
                setattr(task, key, value)
            task.save()
            _event(request, task, "edited", before, changes)
        return Response(task_dto(task))

    def delete(self, request, task_id):
        """Soft delete: the row and its history stay for audit/KPI; lists hide it."""
        task = _my_task(request, task_id)
        with transaction.atomic():
            task.deleted_at = timezone.now()
            task.save()
            _event(request, task, "deleted", _state(task), {})
        return Response(status=204)


class MyTaskDateView(APIView):
    """tasks.reschedule: open tasks only, to today or a future date. original_due stays."""

    permission_classes = [IsEmployee]

    def patch(self, request, task_id):
        task = _my_task(request, task_id)
        data, errors = _body(request), {}
        _reject_unknown(data, {"due"}, errors)
        due = _date(data.get("due"), "due", errors)
        if due is not None and due < business_today():
            errors["due"] = ["Pick today or a future date."]
        if errors:
            raise ValidationError(errors)
        if task.status == "done":
            raise ContractError(409, "conflict", message="A completed task cannot be rescheduled.")
        with transaction.atomic():
            before = _state(task)
            task.due_date = due
            task.save()
            _event(request, task, "rescheduled", before, _state(task))
        return Response(task_dto(task))


class MyTaskStatusView(APIView):
    """tasks.setStatus (also me.execute taskStatus). Reopening is allowed; the first
    completion event is recorded once and never recreated."""

    permission_classes = [IsEmployee]

    def patch(self, request, task_id):
        task = _my_task(request, task_id)
        data, errors = _body(request), {}
        _reject_unknown(data, {"status"}, errors)
        status = data.get("status")
        if status not in STATUSES:
            errors["status"] = ["Must be pending, in_progress, done or blocked."]
        if errors:
            raise ValidationError(errors)
        if status == task.status:
            return Response(task_dto(task))
        with transaction.atomic():
            from core.models import Company

            Company.objects.select_for_update().get(pk=request.user.company_id)
            before = _state(task)
            task.status = status
            task.completed_date = business_today() if status == "done" else None
            task.save()
            _event(request, task, "status", before, _state(task))
            if status == "done":
                first_key = f"{task.public_id}:first_completed"
                if not TaskEvent.objects.filter(event_key=first_key).exists():
                    _event(request, task, "first_completed", before, _state(task), key=first_key)
                    from kpi.services import queue_task_completion

                    queue_task_completion(task)  # candidate only, never applied here

                from notifications.services import notify

                notify(
                    company_id=task.company_id,
                    event_key=f"task-completed-congrats:{task.public_id}",
                    title="🎉 Task Completed!",
                    body=(
                        f"Congratulations! You completed '{task.title}'. "
                        "Great job keeping the workflow on track!"
                    ),
                    audience="employee",
                    users=[task.employee.user],
                    related=("task", task.public_id),
                )
        return Response(task_dto(task))


# --- admin read-only ---


class AdminTasksView(APIView):
    """Everyone's tasks. Admin can read all tasks with filters, or assign tasks to employees (D4).

    Filters: employeeId, departmentId, status, priority, from/to (due date), search, overdue=true.
    """

    permission_classes = [IsAdmin]

    def get(self, request):
        params, errors = request.query_params, {}
        rows = Task.objects.filter(deleted_at__isnull=True).select_related(
            "employee__user", "created_by", "declined_by"
        )
        if params.get("employeeId"):
            rows = rows.filter(employee__employee_code=params["employeeId"])
        if params.get("departmentId"):
            rows = rows.filter(employee__department__public_id=params["departmentId"])
        if params.get("status"):
            if params["status"] not in STATUSES:
                errors["status"] = [f"Must be one of: {', '.join(STATUSES)}."]
            rows = rows.filter(status=params["status"])
        if params.get("priority"):
            if params["priority"] not in PRIORITIES:
                errors["priority"] = ["Must be low, medium or high."]
            rows = rows.filter(priority=params["priority"])
        for key, lookup in (("from", "due_date__gte"), ("to", "due_date__lte")):
            if params.get(key):
                value = _date(params[key], key, errors)
                if value:
                    rows = rows.filter(**{lookup: value})
        if params.get("search"):
            term = params["search"].strip()
            rows = rows.filter(Q(title__icontains=term) | Q(client__icontains=term))
        if params.get("overdue") == "true":
            now = timezone.now()
            today = business_today()
            rows = rows.filter(
                (
                    Q(due_at__isnull=False, due_at__lt=now)
                    | Q(due_at__isnull=True, due_date__lt=today, started_at__isnull=False)
                )
                & Q(status="in_progress")
            )
        if errors:
            raise ValidationError(errors)
        return Response([task_dto(t) for t in rows.order_by("due_date", "public_id")])

    def _read_only(self, request, *args, **kwargs):
        raise ContractError(403, "forbidden", message="Admins can view tasks but not change them.")

    post = put = patch = delete = _read_only


class AdminTaskView(APIView):
    """One task, read-only for admins (other company or missing -> 404)."""

    permission_classes = [IsAdmin]

    def get(self, request, task_id):
        task = get_scoped_or_404(
            Task.objects.select_related("employee__user", "created_by", "declined_by").filter(
                deleted_at__isnull=True
            ),
            public_id=task_id,
        )
        return Response(task_dto(task))

    def _read_only(self, request, *args, **kwargs):
        raise ContractError(403, "forbidden", message="Admins can view tasks but not change them.")

    post = put = patch = delete = _read_only


class StartWorkingView(APIView):
    """POST /api/tasks/{id}/start (and /api/v1/tasks/{id}/start)

    Assignee starts working on an assigned or self task.
    Sets status=in_progress, started_at=now, due_at=compute_due_at(...).
    """

    permission_classes = [IsFullyAuthenticated]

    def post(self, request, task_id):
        with transaction.atomic():
            task = get_scoped_or_404(
                # Lock the task only: PostgreSQL refuses to lock the nullable declined_by join.
                Task.objects.select_for_update(of=("self",))
                .select_related("employee__user", "created_by", "declined_by")
                .filter(deleted_at__isnull=True),
                public_id=task_id,
            )
            # Only the assignee can call it (otherwise 403)
            if task.employee.user_id != request.user.id:
                raise ContractError(
                    403, "forbidden", message="Only the assignee can start working on this task."
                )

            # Allowed from pending_activation or not_started (otherwise 409)
            if task.status not in ("pending_activation", "not_started"):
                raise ContractError(
                    409, "conflict", message=f"Task cannot be started from status '{task.status}'."
                )

            before = _state(task)
            now = timezone.now()
            task.status = "in_progress"
            task.started_at = now
            # A deadline the admin approved wins; otherwise count working time from now.
            if task.due_at is None:
                due_at = compute_due_at(task.employee, now, task.estimated_minutes or 240)
                local = due_at.astimezone(business_tz())
                task.due_at = due_at
                task.due_date = local.date()
                task.original_due = task.due_date
                task.due_time = local.time().replace(second=0, microsecond=0)
            task.save()

            _event(request, task, "started", before, _state(task))

            # If creator is not assignee, notify creator
            if task.created_by_id != request.user.id:
                creator_role = task.created_by.role
                notify(
                    company_id=task.company_id,
                    event_key=f"task-started:{task.public_id}",
                    title="Task Started",
                    body=f"{request.user.full_name} started {task.title}",
                    audience="admin" if creator_role == "admin" else "employee",
                    users=[task.created_by],
                    related=("task", task.public_id),
                )

            return Response(task_dto(task))


class DeclineTaskView(APIView):
    """POST /api/tasks/{id}/decline (and /api/v1/tasks/{id}/decline)

    Declines an assigned task. Requires reason (min 10 chars) and face_to_face_confirmed=true.
    Only for assigned tasks (created_by != assigned_to).
    Allowed from pending_activation or in_progress.
    """

    permission_classes = [IsFullyAuthenticated]

    def post(self, request, task_id):
        with transaction.atomic():
            task = get_scoped_or_404(
                # Lock the task only: PostgreSQL refuses to lock the nullable declined_by join.
                Task.objects.select_for_update(of=("self",))
                .select_related("employee__user", "created_by", "declined_by")
                .filter(deleted_at__isnull=True),
                public_id=task_id,
            )

            # Caller must be assignee OR admin
            is_assignee = task.employee.user_id == request.user.id
            is_admin = request.user.role == "admin"
            if not (is_assignee or is_admin):
                raise ContractError(
                    403, "forbidden", message="You do not have permission to decline this task."
                )

            # Self tasks cannot be declined
            if task.created_by_id == task.employee.user_id:
                raise ContractError(
                    409, "conflict", message="Self-created tasks can't be declined."
                )

            # Status must be pending_activation or in_progress
            if task.status not in ("pending_activation", "in_progress"):
                raise ContractError(
                    409, "conflict", message=f"Cannot decline a task in '{task.status}' status."
                )

            data = request.data if isinstance(request.data, dict) else {}
            reason = data.get("reason")
            face_to_face_confirmed = data.get("face_to_face_confirmed")

            errors = {}
            if not isinstance(reason, str) or len(reason.strip()) < 10:
                errors["reason"] = ["Reason is required and must be at least 10 characters."]
            if face_to_face_confirmed is not True:
                errors["face_to_face_confirmed"] = ["Face-to-face confirmation is required."]
            if errors:
                raise ValidationError(errors)

            before = _state(task)
            task.status = "declined"
            task.declined_at = timezone.now()
            task.declined_by = request.user
            task.decline_reason = reason.strip()
            task.face_to_face_confirmed = True
            task.save()

            _event(request, task, "declined", before, _state(task))

            # Notify the other party
            if is_assignee:
                creator_role = task.created_by.role
                notify(
                    company_id=task.company_id,
                    event_key=f"task-declined:{task.public_id}",
                    title="Task Declined",
                    body=f"{request.user.full_name} declined {task.title}: {task.decline_reason}",
                    audience="admin" if creator_role == "admin" else "employee",
                    users=[task.created_by],
                    related=("task", task.public_id),
                )
            else:
                notify(
                    company_id=task.company_id,
                    event_key=f"task-declined:{task.public_id}",
                    title="Task Declined",
                    body=(
                        f"{request.user.full_name} marked {task.title} as declined: "
                        f"{task.decline_reason}"
                    ),
                    audience="employee",
                    users=[task.employee.user],
                    related=("task", task.public_id),
                )

            return Response(task_dto(task))
