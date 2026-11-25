"""Task extraction, assignee resolution, and duration estimation (Sections 6.2 - 6.4)."""

import datetime as dt
import json
import math
import re
from dataclasses import dataclass, field

from django.utils import timezone

from ai.client import get_client
from people.models import Employee, EmployeeStatus
from tasks.due import format_duration
from tasks.models import IrisTaskDraft, Task

EXTRACTION_SYSTEM_PROMPT = """You are Iris, a workplace assistant. Extract tasks from the message.
Return ONLY valid JSON matching this schema:
{"tasks": [{"original_text": "...", "improved_title": "...",
  "improved_description": "...", "mentions": ["..."],
  "effort_hours": 4.0, "priority": "medium", "user_time_text": null}]}
Rules:
- Split into separate tasks; one task = one clear piece of work.
- improved_title: short, clear, action-first (max 80 chars).
- improved_description: 1–3 sentences, professional, SAME meaning.
  Never add scope, tools, or steps the user did not imply.
- Language: if the input is English or romanized Bangla (Banglish), write the improved text
  in English. If the input is in Bangla script, keep Bangla script.
- mentions: array of exact names or @handles the user wrote for who should do each task.
  Do NOT guess IDs.
- effort_hours: realistic working-hours estimate to finish (0.5 to 80).
- priority: low | medium | high (urgent words → high).
- user_time_text: any time limit the user stated ("in 2 hours", "2 days", "by tomorrow"), else null.
"""


@dataclass
class RawTaskSchema:
    original_text: str = ""
    improved_title: str = ""
    improved_description: str = ""
    mentions: list[str] = field(default_factory=list)
    effort_hours: float = 4.0
    priority: str = "medium"
    user_time_text: str | None = None


def extract_raw_tasks(message: str) -> list[RawTaskSchema] | None:
    """Calls the LLM with structured JSON output and validates the result.

    Retries once on JSON/schema error.
    """
    client = get_client()

    for attempt in range(2):
        prompt_system = EXTRACTION_SYSTEM_PROMPT
        if attempt == 1:
            prompt_system += "\nReturn only valid JSON matching the schema."
        try:
            raw_json = client.complete(prompt_system, message, json_output=True)
            # Remove any markdown code block wrappers if present
            raw_json = re.sub(r"^```(?:json)?\s*", "", raw_json.strip())
            raw_json = re.sub(r"\s*```$", "", raw_json)
            data = json.loads(raw_json)
            if isinstance(data, list):
                tasks_data = data
            elif isinstance(data, dict):
                tasks_data = data.get("tasks")
                if tasks_data is None and any(
                    k in data for k in ("improved_title", "title", "original_text")
                ):
                    tasks_data = [data]
            else:
                continue
            if not isinstance(tasks_data, list):
                continue
            parsed_tasks: list[RawTaskSchema] = []
            for item in tasks_data:
                if not isinstance(item, dict):
                    continue
                effort = item.get("effort_hours", 4.0)
                try:
                    effort = float(effort)
                except (TypeError, ValueError):
                    effort = 4.0
                raw_mentions = item.get("mentions", [])
                if isinstance(raw_mentions, str):
                    mentions = [m.strip() for m in raw_mentions.split(",") if m.strip()]
                elif isinstance(raw_mentions, list):
                    mentions = [
                        str(m).strip()
                        for m in raw_mentions
                        if isinstance(m, (str, int)) and str(m).strip()
                    ]
                else:
                    mentions = []
                parsed_tasks.append(
                    RawTaskSchema(
                        original_text=str(item.get("original_text") or ""),
                        improved_title=str(
                            item.get("improved_title") or item.get("title") or ""
                        ),
                        improved_description=str(
                            item.get("improved_description") or item.get("description") or ""
                        ),
                        mentions=mentions,
                        effort_hours=effort,
                        priority=str(item.get("priority", "medium") or "medium"),
                        user_time_text=item.get("user_time_text"),
                    )
                )
            if parsed_tasks:
                return parsed_tasks[:10]
        except Exception:
            continue
    return None


def _parse_duration_text(text: str | None, daily_hours: float) -> int | None:
    """Attempts to parse a duration from text like '2 hours', '3 days', '30m'."""
    if not text:
        return None
    match = re.search(
        r"(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|days?|d)\b", text, re.IGNORECASE
    )
    if not match:
        return None
    val = float(match.group(1))
    unit = match.group(2).lower()
    if unit.startswith("d"):
        return max(15, int(val * daily_hours * 60))
    if unit.startswith("h"):
        return max(15, int(val * 60))
    if unit.startswith("m"):
        return max(15, int(val))
    return None


def resolve_tasks_and_create_drafts(user, raw_tasks: list[RawTaskSchema]) -> dict:
    """Resolves assignees, computes durations, stores IrisTaskDraft, and formats response."""
    company = user.company
    active_employees = list(
        Employee.objects.filter(company=company, status=EmployeeStatus.ACTIVE).select_related(
            "user", "job_role"
        )
    )
    my_employee = next((e for e in active_employees if e.user_id == user.id), None)
    if my_employee is None:
        my_employee = Employee.objects.filter(company=company, user=user).first()

    drafts = []
    refused = []

    for _index, task in enumerate(raw_tasks):
        priority = task.priority.lower()
        if priority not in ("low", "medium", "high"):
            priority = "medium"

        title = (
            task.improved_title.strip()[:80] or task.original_text.strip()[:80] or "Untitled task"
        )
        description = task.improved_description.strip() or task.original_text.strip()

        assignees = []
        unresolved = []

        if user.role == "employee":
            # Employee: only assign to self
            # Check if mentions explicitly reference someone else
            is_for_other = False
            for mention in task.mentions:
                clean_m = mention.lstrip("@").strip().lower()
                if not clean_m:
                    continue
                # If mention doesn't match self
                self_names = [
                    user.username.lower(),
                    user.full_name.lower(),
                    user.full_name.split()[0].lower(),
                ]
                if my_employee:
                    self_names.append(my_employee.employee_code.lower())
                if clean_m not in self_names and not any(clean_m in n for n in self_names):
                    is_for_other = True
                    break

            if is_for_other:
                refused.append(
                    {
                        "original_text": task.original_text or title,
                        "reason": (
                            "You can only create tasks for yourself. "
                            "Ask an admin to assign tasks to others."
                        ),
                    }
                )
                continue

            if my_employee:
                assignees.append(
                    {
                        "id": my_employee.id,
                        "name": user.full_name,
                        "role": my_employee.job_role.name if my_employee.job_role else "Employee",
                    }
                )
        else:
            # Admin: resolve mentions against active employees
            if task.mentions:
                for mention in task.mentions:
                    clean_m = mention.lstrip("@").strip().lower()
                    if not clean_m:
                        continue
                    matches = [
                        e
                        for e in active_employees
                        if clean_m
                        in (
                            e.employee_code.lower(),
                            e.user.username.lower(),
                            e.user.full_name.lower(),
                        )
                        or clean_m in [p.lower() for p in e.user.full_name.split()]
                    ]
                    if not matches:
                        matches = [
                            e
                            for e in active_employees
                            if clean_m in e.user.full_name.lower()
                            or clean_m in e.user.username.lower()
                        ]

                    if len(matches) == 1:
                        target = matches[0]
                        if not any(a["id"] == target.id for a in assignees):
                            assignees.append(
                                {
                                    "id": target.id,
                                    "name": target.user.full_name,
                                    "role": target.job_role.name if target.job_role else "Employee",
                                }
                            )
                    else:
                        candidates = [
                            {
                                "id": e.id,
                                "name": e.user.full_name,
                                "role": e.job_role.name if e.job_role else "Employee",
                            }
                            for e in (matches if matches else active_employees[:5])
                        ]
                        unresolved.append({"text": mention, "candidates": candidates})
            else:
                # Default assignee = admin themself
                if my_employee:
                    assignees.append(
                        {
                            "id": my_employee.id,
                            "name": user.full_name,
                            "role": my_employee.job_role.name if my_employee.job_role else "Admin",
                        }
                    )
                elif active_employees:
                    assignees.append(
                        {
                            "id": active_employees[0].id,
                            "name": active_employees[0].user.full_name,
                            "role": active_employees[0].job_role.name
                            if active_employees[0].job_role
                            else "Employee",
                        }
                    )

        # Duration estimate (Section 6.4)
        target_emp = None
        if assignees:
            target_emp = next((e for e in active_employees if e.id == assignees[0]["id"]), None)
        if target_emp is None:
            target_emp = my_employee or (active_employees[0] if active_employees else None)

        daily_hours = target_emp.working_hours if target_emp else 8.0
        specified_duration = _parse_duration_text(task.user_time_text, daily_hours)

        if specified_duration is not None:
            estimated_minutes = specified_duration
            estimate_reason = "Time you specified"
        elif task.user_time_text:
            estimated_minutes = int(task.effort_hours * 60)
            estimate_reason = "Based on the time you specified"
        else:
            # Load factor calculation
            open_count = 0
            if target_emp:
                open_count = Task.objects.filter(
                    employee=target_emp,
                    deleted_at__isnull=True,
                    status__in=["pending_activation", "not_started", "in_progress", "pending"],
                ).count()

            if open_count <= 2:
                load_factor = 1.0
            elif open_count <= 5:
                load_factor = 1.25
            else:
                load_factor = 1.5

            raw_minutes = max(0.5, task.effort_hours) * 60 * load_factor
            # Rounded up to next 30 min
            estimated_minutes = max(30, int(math.ceil(raw_minutes / 30.0) * 30))
            effort_str = (
                f"{int(task.effort_hours)}"
                if task.effort_hours.is_integer()
                else f"{task.effort_hours}"
            )
            estimate_reason = (
                f"~{effort_str}h of work · {open_count} open task{'s' if open_count != 1 else ''}"
            )

        estimated_label = format_duration(estimated_minutes, daily_hours)

        drafts.append(
            {
                "index": len(drafts),
                "original_text": task.original_text or title,
                "improved_title": title,
                "improved_description": description,
                "priority": priority,
                "estimated_minutes": estimated_minutes,
                "estimated_label": estimated_label,
                "estimate_reason": estimate_reason,
                "assignees": assignees,
                "unresolved_mentions": unresolved,
                "status": "open",
            }
        )

    # Save to IrisTaskDraft table (Section 6.6)
    draft_batch = IrisTaskDraft.objects.create(
        company=company,
        user=user,
        payload=drafts,
        status=IrisTaskDraft.Status.OPEN,
        expires_at=timezone.now() + dt.timedelta(hours=24),
    )

    msg = (
        f"I prepared {len(drafts)} task{'s' if len(drafts) != 1 else ''}. Review and confirm."
        if drafts
        else "I couldn't prepare any tasks from your message."
    )
    if len(raw_tasks) > 10:
        msg = "I prepared 10 tasks (capped at 10). Review and confirm."

    return {
        "type": "task_drafts",
        "message": msg,
        "draft_batch_id": str(draft_batch.id),
        "drafts": drafts,
        "refused": refused,
    }
