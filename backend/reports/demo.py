"""Dev-only structured report and Meeting Zone fixtures from the frontend mock."""

import datetime as dt

from accounts.models import User
from attendance.dto import break_dto
from attendance.leave import iso_utc, scheduled
from attendance.models import BreakEntry, Meeting
from core.tenancy import tenant_context
from people import demo_data
from people.models import Employee
from reports.models import DailyReport, PeriodReport, ReportItem, ReportTimeSnapshot
from reports.periods import build, freeze
from reports.services import capture, report_id
from reports.time import instant, time_snapshot

MEETINGS = [
    ("IA-1024", "2026-11-02", "10:30", "11:00", "Week kickoff with Digital Marketing", ""),
    (
        "IA-1024",
        "2026-11-03",
        "11:30",
        "12:15",
        "Shapla Foods ad set review",
        "Client asked for two more headline options.",
    ),
    ("IA-1024", "2026-11-04", "16:00", "16:40", "Meghna Textiles creative sign-off", ""),
    ("IA-1024", "2026-11-05", "12:00", "12:30", "Padma Travels audience research call", ""),
    (
        "IA-1024",
        "2026-11-07",
        "14:00",
        "15:00",
        "Winter campaign launch planning",
        "Budget split agreed: 60% Meta, 40% Google.",
    ),
    ("IA-1024", "2026-11-09", "11:00", "11:45", "Campaign review with Nabila", ""),
    ("IA-1024", "2026-11-09", "15:00", "15:30", "Nodi Fashion product feed handover", ""),
    ("IA-1024", "2026-11-10", "10:00", "10:30", "Padma Travels weekly sync", ""),
    ("IA-1003", "2026-11-09", "11:00", "11:45", "Campaign review with Nabila", ""),
    ("IA-1007", "2026-11-09", "12:00", "12:40", "Brand refresh critique", ""),
    ("IA-1015", "2026-11-09", "14:00", "14:30", "Sprint planning", ""),
]
BREAKS = [
    ("IA-1024", "2026-11-02", "13:30", "14:00"),
    ("IA-1024", "2026-11-03", "13:30", "14:45"),
    ("IA-1024", "2026-11-04", "13:15", "14:00"),
    ("IA-1024", "2026-11-05", "13:30", "14:00"),
    ("IA-1024", "2026-11-07", "13:20", "13:55"),
    ("IA-1024", "2026-11-07", "17:00", "17:15"),
    ("IA-1024", "2026-11-09", "13:30", "14:10"),
    ("IA-1003", "2026-11-09", "13:30", "14:15"),
    ("IA-1015", "2026-11-09", "14:30", "15:10"),
    ("IA-1007", "2026-11-10", "10:20", None),
    ("IA-1013", "2026-11-10", "11:10", None),
]
TEAM_DONE = [
    "Finished the planned client delivery for today",
    "Reviewed feedback and updated the working files",
    "Shared progress with the team lead",
]
TEAM_NEXT = ["Follow up on client feedback", "Prepare the next delivery"]
RAHIM_DONE = {
    1: [
        "Set up November campaign calendar — Shapla Foods",
        "Refreshed lookalike audiences — Padma Travels",
    ],
    2: ["Shapla Foods ad set built and scheduled", "Weekly spend report sent to Nabila"],
    3: [
        "Reviewed Shapla Foods headlines with the client",
        "Fixed UTM tags on three Nodi Fashion ads",
    ],
    4: ["Meghna Textiles creative approved on first review", "Paused two under-performing ad sets"],
    7: [
        "Winter campaign launched for Shapla Foods (4 ad sets)",
        "Budget split agreed: 60% Meta, 40% Google",
    ],
    9: [
        "Shapla Foods carousel copy delivered early",
        "Helped finish the Nodi Fashion product feed",
    ],
}
UPCOMING = [
    "Retargeting audiences for Meghna Textiles",
    "Padma Travels banner set revisions",
    "Monthly performance report draft",
    "Pixel check for Nodi Fashion once access arrives",
]


def at(date, time):
    day = dt.date.fromisoformat(date) if isinstance(date, str) else date
    return instant(day, dt.time.fromisoformat(time))


def clear_reports(company):
    # DEBUG-gated seed_demo has cleared correction flags before calling this reset.
    for model in (PeriodReport, ReportTimeSnapshot, ReportItem, DailyReport, Meeting, BreakEntry):
        model.all_companies.filter(company_id=company.pk).delete()


def seed_meetings(employees, admin):
    for index, (code, day, start, end, title, note) in enumerate(MEETINGS, 1):
        row = Meeting.objects.create(
            public_id=f"M-{index:04}",
            employee=employees[code],
            work_date=day,
            start_at=at(day, start),
            end_at=at(day, end),
            title=title,
            note=note,
        )
        Meeting.objects.filter(pk=row.pk).update(created_at=at(day, end), updated_at=at(day, end))
    for index, (code, day, start, end) in enumerate(BREAKS, 1):
        stopped_by_admin = index == 2
        BreakEntry.objects.create(
            public_id=f"B-{index:04}",
            employee=employees[code],
            started_at=at(day, start),
            ended_at=at(day, end) if end else None,
            version=2 if end else 1,
            ended_by=admin if stopped_by_admin else None,
            end_reason="Left running after lunch." if stopped_by_admin else "",
            reminded_at=at(day, "14:30") if stopped_by_admin else None,
        )


def seed_report(employee, day, submitted, done, upcoming, note="", snapshot=None):
    report = DailyReport.objects.create(
        public_id=report_id(employee, day),
        employee=employee,
        report_date=day,
        name_snapshot=employee.user.full_name,
        username_snapshot=employee.user.username,
        role_snapshot=employee.job_role.name,
        day_note=note,
    )
    for kind, prefix, texts in [("done", "done", done), ("upcoming", "next", upcoming)]:
        for ordinal, text in enumerate(texts, 1):
            ReportItem.objects.create(
                daily_report=report,
                list_kind=kind,
                ordinal=ordinal,
                client_item_id=f"{prefix}:{ordinal}",
                text=text,
            )
    capture(report, submitted, snapshot=snapshot)


def october_time(employee, day):
    """October sources are embedded only in the report snapshots, exactly as the mock."""
    number = day.day
    overtime = 3600 if number % 6 == 0 else 0
    rest = 2700 if number % 3 == 0 else 2100
    gross = 33000 + overtime
    meeting = []
    clients = ["Shapla Foods", "Padma Travels", "Meghna Textiles", "Nodi Fashion"]
    if number % 2 == 0:
        stamp = iso_utc(at(day, "11:40"))
        meeting = [
            {
                "id": f"seed-meeting:{day}",
                "employeeId": employee.employee_code,
                "date": str(day),
                "title": f"{clients[number % 4]} weekly sync",
                "startAt": iso_utc(at(day, "11:00")),
                "endAt": stamp,
                "createdAt": stamp,
                "updatedAt": stamp,
            }
        ]
    entry = BreakEntry(
        public_id=f"seed-break:{day}",
        employee=employee,
        version=2,
        started_at=at(day, "13:30"),
        ended_at=at(day, "14:15" if number % 3 == 0 else "14:05"),
    )
    return {
        "grossSeconds": gross,
        "breakSeconds": rest,
        "workingSeconds": gross - rest,
        "meetingSeconds": 2400 if meeting else 0,
        "approvedOvertimeSeconds": overtime,
        "meetings": meeting,
        "breaks": [break_dto(entry)],
    }


def seed_reports(company):
    with tenant_context(company):
        employees = {
            e.employee_code: e for e in Employee.objects.select_related("user", "job_role")
        }
        admin = User.objects.get(company_id=company.pk, username="sadia.karim")
        seed_meetings(employees, admin)
        ordered = [
            "IA-1024",
            "IA-1001",
            "IA-1002",
            "IA-1003",
            "IA-1015",
            "IA-1013",
            "IA-1011",
            "IA-1019",
        ]
        ordered += [row[0] for row in demo_data.EMPLOYEES if row[0] not in ordered]
        dates = {}
        times = ["21:42", "20:05", "21:58", "19:31", "23:12", "19:20"]
        for number in (8, 9, 10):
            day = dt.date(2026, 11, number)
            for index, code in enumerate(ordered[:22]):
                if number == 9 and index in (6, 7, 21):
                    submitted = at("2026-11-10", "09:15" if index == 6 else "10:02")
                else:
                    submitted = at(day, times[index] if index < len(times) else "21:10")
                dates[(code, day)] = submitted
        for number, time in [(1, "19:48"), (2, "21:10"), (3, "20:55"), (4, "23:20"), (7, "22:15")]:
            dates[("IA-1024", dt.date(2026, 11, number))] = at(dt.date(2026, 11, number), time)
        for number in (8, 10):
            dates.pop(("IA-1024", dt.date(2026, 11, number)))
        for (code, day), submitted in sorted(dates.items()):
            rahim = code == "IA-1024"
            seed_report(
                employees[code],
                day,
                submitted,
                RAHIM_DONE.get(day.day, TEAM_DONE[:2]) if rahim else TEAM_DONE,
                [UPCOMING[day.day % 4], UPCOMING[(day.day + 1) % 4]] if rahim else TEAM_NEXT,
                "Nodi Fashion pixel check is blocked: waiting for website admin access."
                if rahim and day.day == 3
                else "",
                snapshot=time_snapshot(employees[code], day, submitted),
            )
        employee = employees["IA-1024"]
        clients = ["Shapla Foods", "Padma Travels", "Meghna Textiles", "Nodi Fashion"]
        for number in range(1, 32):
            day = dt.date(2026, 10, number)
            if not scheduled(employee, day) or number in (14, 27):
                continue
            client = clients[number % 4]
            done = [
                f"{client} campaign checks and budget pacing",
                f"Creative brief sent for {clients[(number + 1) % 4]}",
            ]
            if number % 4 == 0:
                done.append(f"{client} monthly numbers shared with the client")
            submitted = at("2026-10-21", "09:20") if number == 20 else at(day, "19:40")
            seed_report(
                employee,
                day,
                submitted,
                done,
                [f"{clients[(number + 2) % 4]} audience refresh", "Daily spend review"],
                "Meta billing was down for two hours; campaigns resumed by 3 PM."
                if number == 12
                else "",
                snapshot=october_time(employee, day),
            )
        return DailyReport.objects.count(), Meeting.objects.count()


# Rahim's period reports: October and the week of 26 Oct submitted, 2-8 Nov a draft to review.
PERIODS = [
    ("monthly", "2026-10-01", "2026-10-31", ("2026-11-01", "10:05")),
    ("weekly", "2026-10-26", "2026-11-01", ("2026-11-02", "09:40")),
    ("weekly", "2026-11-02", "2026-11-08", None),
]


def seed_period_reports(company):
    with tenant_context(company):
        employee = Employee.objects.select_related("user", "job_role").get(employee_code="IA-1024")
        for kind, first, last, submitted in PERIODS:
            report = build(
                employee, kind, dt.date.fromisoformat(first), dt.date.fromisoformat(last)
            )
            if submitted:
                report.reviewed = report.acknowledged_incomplete = True
                freeze(report, at(*submitted))
            report.save()
        return PeriodReport.objects.count()
