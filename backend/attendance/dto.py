from attendance.leave import iso_utc


def meeting_dto(row):
    value = {
        "id": row.public_id,
        "employeeId": row.employee.employee_code,
        "date": row.work_date.isoformat(),
        "title": row.title,
        "startAt": iso_utc(row.start_at),
        "endAt": iso_utc(row.end_at),
        "createdAt": iso_utc(row.created_at),
        "updatedAt": iso_utc(row.updated_at),
    }
    if row.note:
        value["note"] = row.note
    return value


def break_dto(row):
    value = {
        "id": row.public_id,
        "employeeId": row.employee.employee_code,
        "startedAt": iso_utc(row.started_at),
        "version": row.version,
    }
    for field, key in [("ended_at", "endedAt"), ("reminded_at", "remindedAt")]:
        if getattr(row, field):
            value[key] = iso_utc(getattr(row, field))
    if row.ended_by_id:
        value["endedBy"] = row.ended_by.username
    if row.end_reason:
        value["endReason"] = row.end_reason
    return value
