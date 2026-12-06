"""API views for managing Istiak AI task drafts (Confirm & Discard, Sections 6.7 - 6.8)."""

import uuid
from typing import Any

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from assistant.deadlines import parse_local_iso
from attendance.policy import business_tz
from core.access import IsFullyAuthenticated
from core.errors import ContractError
from notifications.services import notify
from people.models import Employee, EmployeeStatus
from tasks.due import format_duration
from tasks.models import IrisTaskDraft, Task, TaskEvent
from tasks.views import task_dto


def _pick(item: dict, *keys: str):
    """The web client sends camelCase, API callers snake_case; accept both."""
    for key in keys:
        if key in item and item[key] is not None:
            return item[key]
    return None


class TaskDraftBatchDetailView(APIView):
    """GET details of an Istiak AI task draft batch."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request, draft_batch_id):
        try:
            batch = IrisTaskDraft.objects.get(
                id=draft_batch_id, company_id=request.user.company_id, user=request.user
            )
        except (IrisTaskDraft.DoesNotExist, ValueError, ValidationError) as exc:
            raise NotFound("Draft batch not found.") from exc
        if batch.expires_at <= timezone.now() and batch.status == IrisTaskDraft.Status.OPEN:
            batch.status = IrisTaskDraft.Status.EXPIRED
            batch.save(update_fields=["status"])
        return Response(
            {
                "id": str(batch.id),
                "status": batch.status,
                "payload": batch.payload,
                "expiresAt": batch.expires_at.isoformat(),
                "confirmedAt": batch.confirmed_at.isoformat() if batch.confirmed_at else None,
            }
        )


class ConfirmTaskDraftsView(APIView):
    """POST /api/iris/task-drafts/{draft_batch_id}/confirm

    Saves confirmed draft tasks to database and notifies assignees.
    Idempotent: confirming an already confirmed draft returns existing task IDs.
    """

    permission_classes = [IsFullyAuthenticated]

    def post(self, request, draft_batch_id):
        with transaction.atomic():
            try:
                batch = IrisTaskDraft.objects.select_for_update().get(
                    id=draft_batch_id, company_id=request.user.company_id, user=request.user
                )
            except (IrisTaskDraft.DoesNotExist, ValueError, ValidationError) as exc:
                raise NotFound("Draft batch not found.") from exc

            data = request.data if isinstance(request.data, dict) else {}
            drafts_to_confirm = data.get("drafts")
            if drafts_to_confirm is None:
                # Single draft format
                if "index" in data:
                    drafts_to_confirm = [data]
                else:
                    raise ValidationError({"drafts": ["Provide drafts to confirm."]})
            if not isinstance(drafts_to_confirm, list) or not drafts_to_confirm:
                raise ValidationError({"drafts": ["Drafts list cannot be empty."]})

            stored_payload: list[dict[str, Any]] = list(batch.payload)
            for item in drafts_to_confirm:
                if not isinstance(item, dict):
                    raise ValidationError({"drafts": ["Each draft must be an object."]})
            needs_creating = any(
                isinstance(item.get("index"), int)
                and 0 <= item["index"] < len(stored_payload)
                and not (
                    stored_payload[item["index"]].get("status") == "confirmed"
                    and stored_payload[item["index"]].get("task_ids")
                )
                for item in drafts_to_confirm
            )
            # A retry of an already-approved draft must keep working after expiry.
            if needs_creating and batch.expires_at <= timezone.now():
                batch.status = IrisTaskDraft.Status.EXPIRED
                batch.save(update_fields=["status"])
                raise ContractError(410, "expired", message="This draft batch has expired.")

            if needs_creating and batch.status == IrisTaskDraft.Status.DISCARDED:
                raise ContractError(
                    409, "discarded", message="This draft batch has been discarded."
                )
            active_employees_list = list(
                Employee.objects.filter(
                    company_id=request.user.company_id, status=EmployeeStatus.ACTIVE
                ).select_related("user")
            )
            active_by_id = {e.id: e for e in active_employees_list}
            active_by_code = {e.employee_code: e for e in active_employees_list}

            my_employee = next(
                (e for e in active_employees_list if e.user_id == request.user.id), None
            )
            if my_employee is None:
                my_employee = Employee.objects.filter(
                    company_id=request.user.company_id, user=request.user
                ).first()

            all_tasks = []

            for item in drafts_to_confirm:
                idx = item.get("index")
                if (
                    not isinstance(idx, int)
                    or isinstance(idx, bool)
                    or not (0 <= idx < len(stored_payload))
                ):
                    raise ValidationError({"index": [f"Invalid draft index: {idx}"]})

                stored_draft = stored_payload[idx]

                # Check if this draft was already confirmed (idempotency)
                existing_ids = stored_draft.get("task_ids") or []
                if stored_draft.get("status") == "confirmed" and existing_ids:
                    existing_tasks = list(
                        Task.objects.filter(
                            company_id=request.user.company_id, public_id__in=existing_ids
                        ).select_related("employee__user", "created_by", "declined_by")
                    )
                    all_tasks.extend(existing_tasks)
                    continue

                if stored_draft.get("status") == "discarded":
                    raise ContractError(
                        409, "discarded", message=f"Draft #{idx + 1} was discarded."
                    )

                # Final values from client or stored
                title = str(item.get("title") or stored_draft.get("improved_title") or "").strip()
                if not title:
                    raise ValidationError({"title": ["Task title cannot be empty."]})
                if len(title) > 150:
                    raise ValidationError({"title": ["Title cannot exceed 150 characters."]})

                description = str(
                    item.get("description") or stored_draft.get("improved_description") or ""
                ).strip()
                if len(description) > 1000:
                    raise ValidationError(
                        {"description": ["Description cannot exceed 1000 characters."]}
                    )

                try:
                    estimated_minutes = int(
                        _pick(item, "estimated_minutes", "estimatedMinutes")
                        or stored_draft.get("estimated_minutes")
                        or 240
                    )
                except (ValueError, TypeError) as exc:
                    raise ValidationError(
                        {"estimated_minutes": ["Duration must be an integer."]}
                    ) from exc

                # Duration between 15 minutes and 40 working days (40 * 8 * 60 = 19200)
                if not (15 <= estimated_minutes <= 19200):
                    raise ValidationError(
                        {"estimated_minutes": ["Duration must be between 15m and 40 working days."]}
                    )

                priority = str(
                    item.get("priority") or stored_draft.get("priority") or "medium"
                ).lower()
                if priority not in ("low", "medium", "high"):
                    priority = "medium"

                assignee_ids = _pick(item, "assignee_ids", "assigneeIds")
                if assignee_ids is None:
                    # Fallback to stored assignees
                    assignee_ids = [a["id"] for a in stored_draft.get("assignees", []) if "id" in a]

                if not isinstance(assignee_ids, list) or not assignee_ids:
                    raise ValidationError({"assignee_ids": ["At least one assignee is required."]})

                # Only an admin may assign work to someone else; everyone else, self only.
                if request.user.role != "admin":
                    allowed_self = (
                        {my_employee.id, my_employee.employee_code} if my_employee else set()
                    )
                    if (
                        my_employee is None
                        or len(assignee_ids) != 1
                        or assignee_ids[0] not in allowed_self
                    ):
                        raise ContractError(
                            403,
                            "forbidden",
                            message="Employees can only assign tasks to themselves.",
                        )

                # Validate assignees exist and active
                target_employees = []
                for a_id in assignee_ids:
                    emp = active_by_id.get(a_id)
                    if emp is None and isinstance(a_id, str):
                        emp = active_by_code.get(a_id)
                        if emp is None and a_id.isdigit():
                            emp = active_by_id.get(int(a_id))
                    if emp is None:
                        raise ValidationError(
                            {"assignee_ids": [f"Assignee {a_id} is inactive or does not exist."]}
                        )
                    target_employees.append(emp)

                # Deadline: the reviewed value (edited or Istiak AI's) in business time.
                raw_due = _pick(item, "due_at", "dueAt")
                if raw_due is None and "due_at" not in item and "dueAt" not in item:
                    raw_due = stored_draft.get("due_at")
                due_local = None
                if raw_due:
                    due_local = parse_local_iso(raw_due, business_tz())
                    if due_local is None:
                        raise ValidationError({"due_at": ["Deadline must be a valid date-time."]})
                    if due_local <= timezone.now():
                        raise ValidationError({"due_at": ["Deadline must be in the future."]})
                due_fields = {}
                if due_local is not None:
                    due_fields = {
                        "due_at": due_local,
                        "due_date": due_local.date(),
                        "original_due": due_local.date(),
                        "due_time": due_local.time().replace(second=0, microsecond=0),
                    }

                # Create one task row per assignee
                created_ids = []
                for emp in target_employees:
                    is_self = emp.user_id == request.user.id
                    initial_status = "not_started" if is_self else "pending_activation"
                    task = Task.objects.create(
                        public_id=f"tk-{uuid.uuid4().hex[:12]}",
                        company_id=request.user.company_id,
                        employee=emp,
                        assigned_to=emp,
                        created_by=request.user,
                        title=title,
                        note=description,
                        priority=priority,
                        status=initial_status,
                        estimated_minutes=estimated_minutes,
                        estimate_reason=stored_draft.get("estimate_reason", ""),
                        source="iris",
                        original_text=stored_draft.get("original_text", title),
                        **due_fields,
                    )
                    TaskEvent.objects.create(
                        public_id=f"te-{uuid.uuid4().hex[:12]}",
                        company_id=request.user.company_id,
                        task=task,
                        employee=emp,
                        event_key=f"{task.public_id}:created:{uuid.uuid4().hex[:8]}",
                        event_type="created",
                        from_state={},
                        to_state={"status": task.status, "title": task.title},
                        occurred_at=timezone.now(),
                        actor_user=request.user,
                    )
                    all_tasks.append(task)
                    created_ids.append(task.public_id)

                    # Send notification if not self-assigned
                    if not is_self:
                        duration_label = format_duration(estimated_minutes, emp.working_hours)
                        creator_name = request.user.full_name or request.user.username
                        notify(
                            company_id=request.user.company_id,
                            event_key=f"task-assigned:{task.public_id}",
                            title="New Task Assigned",
                            body=(
                                f"New task from {creator_name}: {task.title} · "
                                f"Estimated {duration_label}"
                            ),
                            audience="employee",
                            users=[emp.user],
                            related=("task", task.public_id),
                        )

                # Update stored draft state
                stored_draft["status"] = "confirmed"
                stored_draft["task_ids"] = created_ids
                stored_draft["confirmed_at"] = timezone.now().isoformat()

            batch.payload = stored_payload
            if all(d.get("status") in ("confirmed", "discarded") for d in stored_payload):
                batch.status = IrisTaskDraft.Status.CONFIRMED
                batch.confirmed_at = timezone.now()
            batch.save()

            return Response(
                {
                    "success": True,
                    "tasks": [task_dto(t) for t in all_tasks],
                    "batchStatus": batch.status,
                }
            )


class DiscardTaskDraftsView(APIView):
    """POST /api/iris/task-drafts/{draft_batch_id}/discard

    Marks one or all drafts in a batch as discarded.
    """

    permission_classes = [IsFullyAuthenticated]

    def post(self, request, draft_batch_id):
        data = request.data if isinstance(request.data, dict) else {}
        target_index = data.get("index")

        with transaction.atomic():
            try:
                batch = IrisTaskDraft.objects.select_for_update().get(
                    id=draft_batch_id, company_id=request.user.company_id, user=request.user
                )
            except (IrisTaskDraft.DoesNotExist, ValueError, ValidationError) as exc:
                raise NotFound("Draft batch not found.") from exc

            stored_payload: list[dict[str, Any]] = list(batch.payload)

            if target_index is not None:
                if (
                    not isinstance(target_index, int)
                    or isinstance(target_index, bool)
                    or not (0 <= target_index < len(stored_payload))
                ):
                    raise ValidationError({"index": [f"Invalid draft index: {target_index}"]})
                if stored_payload[target_index].get("status") == "confirmed":
                    raise ContractError(409, "conflict", message="This draft was already approved.")
                stored_payload[target_index]["status"] = "discarded"
            else:
                for draft in stored_payload:
                    if draft.get("status") == "open":
                        draft["status"] = "discarded"

            batch.payload = stored_payload
            if all(d.get("status") in ("confirmed", "discarded") for d in stored_payload):
                any_confirmed = any(d.get("status") == "confirmed" for d in stored_payload)
                batch.status = (
                    IrisTaskDraft.Status.CONFIRMED
                    if any_confirmed
                    else IrisTaskDraft.Status.DISCARDED
                )
            batch.save()

            return Response({"success": True, "batchStatus": batch.status})
