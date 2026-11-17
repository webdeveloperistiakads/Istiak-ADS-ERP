from attendance.leave import iso_utc
from reports.time import TOTAL_FIELDS, time_snapshot


def items_dto(report):
    lists = {"done": [], "upcoming": []}
    for row in report.items.select_related("task").order_by("list_kind", "ordinal"):
        item = {"id": row.client_item_id, "text": row.text}
        if row.task_id:
            item["taskId"] = row.task.public_id
        if row.due_date:
            item["dueDate"] = row.due_date.isoformat()
        lists[row.list_kind].append(item)
    return lists


def report_dto(report):
    body = {
        "id": report.public_id,
        "kind": "daily",
        "employeeId": report.employee.employee_code,
        "date": report.report_date.isoformat(),
        "nameSnapshot": report.name_snapshot,
        "usernameSnapshot": report.username_snapshot,
        "roleSnapshot": report.role_snapshot,
        **items_dto(report),
        "dayNote": report.day_note,
        "status": report.status,
        "sourceVersion": report.source_version,
    }
    if report.status == "submitted":
        snapshot = report.time_snapshot
        body["time"] = {key: getattr(snapshot, field) for field, key in TOTAL_FIELDS.items()}
        body["time"].update(meetings=snapshot.meetings_snapshot, breaks=snapshot.breaks_snapshot)
        body["submittedAt"] = iso_utc(report.submitted_at)
        body["productivitySnapshot"] = {
            "scheduledSeconds": report.scheduled_seconds,
            "doneCount": report.done_count,
            "upcomingCount": report.upcoming_count,
        }
        if report.pdf_metadata:
            body["pdf"] = report.pdf_metadata
    else:
        body["time"] = time_snapshot(report.employee, report.report_date)
    return body
