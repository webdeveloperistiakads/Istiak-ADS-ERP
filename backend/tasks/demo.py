"""Dev-only task seed mirroring frontend/src/lib/api/mock/data/work.ts (TASK-1 ... TASK-38)."""

import datetime as dt

from people import demo_data
from people.models import Employee
from tasks.models import Task, TaskEvent

ROWS = [
    ("Retargeting audience setup", "Meghna Textiles", "IA-1024", "2026-11-12", "pending", "medium"),
    ("Booking page bug fixes", "Padma Travels", "IA-1007", "2026-11-14", "pending", "high"),
    ("Blog: 10 winter offer ideas", "Shapla Foods", "IA-1009", "2026-11-15", "pending", "low"),
    ("Winter reel — final cut", "Shapla Foods", "IA-1002", "2026-11-11", "in_progress", "high"),
    ("Festive banners ×6", "Meghna Textiles", "IA-1001", "2026-11-12", "in_progress", "medium"),
    ("Winter campaign ad sets", "Shapla Foods", "IA-1024", "2026-11-11", "in_progress", "high"),
    ("Carousel ad copy", "Shapla Foods", "IA-1024", "2026-11-09", "done", "medium"),
    ("Logo animation 5s", "Nodi Fashion", "IA-1019", "2026-11-08", "done", "low"),
    ("Landing page — hero section", "Meghna Textiles", "IA-1015", "2026-11-07", "done", "medium"),
    ("Pixel event check", "Nodi Fashion", "IA-1024", "2026-11-10", "blocked", "high"),
    ("Product shoot edit", "Padma Travels", "IA-1016", "2026-11-08", "blocked", "medium"),
    ("Weekly performance report", "Padma Travels", "IA-1024", "2026-11-14", "pending", "medium"),
    ("Budget reallocation proposal", "Shapla Foods", "IA-1024", "2026-11-15", "pending", "medium"),
    ("Competitor ad library scan", "Meghna Textiles", "IA-1024", "2026-11-17", "pending", "low"),
    ("Banner set — late fix", "Padma Travels", "IA-1024", "2026-11-08", "in_progress", "high"),
]

DETAILS = {
    "Pixel event check": ("Farhana Akter", "Waiting for website admin access", "18:00", None),
    "Winter campaign ad sets": ("Farhana Akter", "4 of 6 ad sets live", "18:00", None),
    "Retargeting audience setup": ("Farhana Akter", "Lookalike + site visitors", None, None),
    "Weekly performance report": ("Sadia Karim", "Template in Drive", None, None),
    "Budget reallocation proposal": ("Farhana Akter", "Move 20% to reels", None, None),
    "Competitor ad library scan": ("Farhana Akter", "10 brands", None, None),
    "Banner set — late fix": ("Nusrat Jahan", "Overdue since 9 Nov · −1 point", None, None),
    "Carousel ad copy": ("Farhana Akter", "", None, "2026-11-08"),
}

# Filler rows bring the board to 14 pending / 11 in progress / 9 done / 4 blocked, 4 overdue.
TARGETS = [("pending", 14), ("in_progress", 11), ("done", 9), ("blocked", 4)]
FILLER_TITLES = [
    "Monthly campaign review",
    "Product creative variants",
    "Client feedback revisions",
    "Landing page QA",
]
FILLER_CLIENTS = ["Padma Travels", "Nodi Fashion", "Meghna Textiles"]
MOCK_TODAY = "2026-11-10"


def _all_rows() -> list[tuple]:
    rows = [(*row, *DETAILS.get(row[0], ("", "", None, None))) for row in ROWS]
    fillers = [e[0] for e in demo_data.EMPLOYEES if e[0] != "IA-1024"]

    def overdue(row):
        return row[4] != "done" and row[3] < MOCK_TODAY

    for status, count in TARGETS:
        while sum(1 for r in rows if r[4] == status) < count:
            i = len(rows)
            needs_overdue = status != "done" and sum(1 for r in rows if overdue(r)) < 4
            rows.append(
                (
                    FILLER_TITLES[i % 4],
                    FILLER_CLIENTS[i % 3],
                    fillers[i % len(fillers)],
                    "2026-11-09" if needs_overdue else "2026-11-20",
                    status,
                    "medium",
                    "",
                    "",
                    None,
                    None,
                )
            )
    return rows


def seed_tasks(company) -> int:
    employees = {
        e.employee_code: e
        for e in Employee.all_companies.filter(company_id=company.company_id).select_related("user")
    }
    TaskEvent.all_companies.filter(company_id=company.company_id).delete()
    Task.all_companies.filter(company_id=company.company_id).delete()
    rows = _all_rows()
    for n, (title, client, code, due, status, priority, assigned, note, time, done) in enumerate(
        rows, start=1
    ):
        employee = employees[code]
        due_date = dt.date.fromisoformat(due)
        completed = dt.date.fromisoformat(done or due) if status == "done" else None
        Task.all_companies.create(
            company_id=company.company_id,
            public_id=f"TASK-{n}",
            employee=employee,
            created_by=employee.user,
            title=title,
            client=client,
            note=note,
            priority=priority,
            status=status,
            due_date=due_date,
            original_due=due_date,
            due_time=dt.time.fromisoformat(time) if time else None,
            completed_date=completed,
            legacy_assigned_by=assigned,
        )
    return len(rows)
