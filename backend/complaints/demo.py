"""Dev-only complaint fixtures from the frontend mock (mock/data/admin-c.ts)."""

import datetime as dt

from accounts.models import User
from complaints.models import Complaint, ComplaintMessage, ComplaintStatusEvent
from core.tenancy import tenant_context
from people import demo_data
from people.models import Employee
from reports.time import instant

# id, title, category, author code (None = anonymous), tags, raised, resolution, extra, messages
# messages: (id, author name or None, body, HH:mm, internal)
COMPLAINTS = [
    (
        "C-0142",
        "AC in editing room not working",
        "Facilities",
        "IA-1016",
        ["IA-1002", "IA-1019"],
        "2026-11-10T16:50",
        "review",
        {"validity": "valid"},
        [
            (
                "M1",
                "Tasnim Rahman",
                "The AC in the editing room has been off since lunch. It's 31°C inside and two "
                "render machines shut down from heat. @Tanvir Ahmed and @Imran Kabir are working "
                "here too.",
                "16:50",
                False,
            ),
            (
                "M2",
                "Tanvir Ahmed",
                "Confirming. We moved the Shapla Foods export to the meeting room for now.",
                "17:02",
                False,
            ),
            (
                "M3",
                "Sadia Karim",
                "Called Hasan Electric, technician can come at 6:30 PM.",
                "17:10",
                True,
            ),
        ],
    ),
    (
        "C-0143",
        "Meeting room double-booked again",
        "Workplace",
        None,
        [],
        "2026-11-09T15:00",
        "review",
        {"hide_name": True},
        [
            (
                "M4",
                None,
                "Third time this week. Client call had to move to the stairs. Please keep a "
                "shared booking calendar.",
                "15:00",
                False,
            )
        ],
    ),
    (
        "C-0144",
        "Projector remote missing",
        "Facilities",
        "IA-1015",
        [],
        "2026-11-09T10:00",
        "review",
        {},
        [
            (
                "M5",
                "author",
                "Conference room projector remote has been missing since Thursday.",
                "10:00",
                False,
            )
        ],
    ),
    (
        "C-0145",
        "Lunch allowance not added",
        "Salary",
        "IA-1013",
        [],
        "2026-11-08T12:00",
        "review",
        {},
        [
            (
                "M6",
                "author",
                "October lunch allowance is missing from my salary slip.",
                "12:00",
                False,
            )
        ],
    ),
    (
        "C-0138",
        "Wi-Fi drops on 3rd floor",
        "Facilities",
        "IA-1024",
        ["IA-1011"],
        "2026-11-02T12:10",
        "resolved",
        {"validity": "valid"},
        [
            (
                "MW1",
                "author",
                "The Wi-Fi on the 3rd floor drops every few minutes. Uploads to Ads Manager keep "
                "failing.",
                "12:10",
                False,
            ),
            ("MW2", "Sadia Karim", "Resolved 6 Nov · new router installed", "14:00", False),
        ],
    ),
    (
        "C-0129",
        "Desk chair broken",
        "Facilities",
        "IA-1024",
        [],
        "2026-10-14T10:30",
        "resolved",
        {},
        [
            (
                "MD1",
                "author",
                "The gas lift on my desk chair is broken and it keeps sinking.",
                "10:30",
                False,
            ),
            ("MD2", "Sadia Karim", "Resolved 16 Oct", "11:00", False),
        ],
    ),
]
REVIEW = [  # C-0141..C-0139: in review, with an admin reply on Rahim's
    ("Overtime hours not counted on 7 Nov", "IA-1015"),
    ("Need second monitor for design work", "IA-1013"),
    ("Overtime on 4 Nov shows 0 points", "IA-1024"),
]
EXTRA = {
    "C-0141": {"resolution": "unsolved", "validity": "valid"},
    "C-0140": {"validity": "invalid"},
    "C-0139": {"hide_name": True, "tagged_ids": ["sadia.karim", "IA-1024"]},
    "C-0137": {"validity": "invalid"},
}


def at(stamp, time=None):
    day = dt.date.fromisoformat(stamp[:10])
    return instant(day, dt.time.fromisoformat(time or stamp[11:16]))


def clear_complaints(company):
    for model in (ComplaintStatusEvent, ComplaintMessage, Complaint):
        model.all_companies.filter(company_id=company.pk).delete()


def rows():
    for index, (title, code) in enumerate(REVIEW):
        public_id = f"C-01{41 - index}"
        raised = "2026-11-05T11:00" if code == "IA-1024" else "2026-11-09T11:00"
        messages = [
            (f"MR{index}", "author", f"{title}. Please check this when possible.", "11:00", False)
        ]
        if code == "IA-1024":
            messages.append(
                (
                    f"MR{index}-reply",
                    "Sadia Karim",
                    "Checking with the overtime rule",
                    "15:20",
                    False,
                )
            )
        category = "Facilities" if index == 1 else "Salary"
        yield (
            public_id,
            title,
            category,
            code,
            [],
            raised,
            "review",
            EXTRA.get(public_id, {}),
            messages,
        )
    yield from COMPLAINTS
    codes = [row[0] for row in demo_data.EMPLOYEES]
    titles = ["Desk chair repair", "Scanner punch correction", "Meeting room equipment"]
    for index in range(18):
        if index in (0, 9):  # C-0138 and C-0129 take these places
            continue
        public_id = f"C-0{138 - index}"
        messages = [
            (f"MS{index}", "Sadia Karim", "Resolved after checking with the team.", "14:00", False)
        ]
        extra = EXTRA.get(public_id, {})
        yield (
            public_id,
            titles[index % 3],
            "Facilities",
            codes[index % len(codes)],
            [],
            "2026-11-06T10:00",
            "resolved",
            extra,
            messages,
        )


def seed_complaints(company):
    with tenant_context(company):
        employees = {e.employee_code: e.user for e in Employee.objects.select_related("user")}
        by_name = {u.full_name: u for u in User.objects.all()}
        for public_id, title, category, code, tags, raised, resolution, extra, messages in rows():
            author = employees.get(code) if code else None
            first = next((m for m in messages if m[1] == "author"), messages[0])
            complaint = Complaint.objects.create(
                public_id=public_id,
                author=author,
                title=title,
                category=category,
                body=first[2],
                tagged_ids=extra.get("tagged_ids", tags),
                hide_name=extra.get("hide_name", False),
                raised_at=at(raised),
                resolution=extra.get("resolution", resolution),
                validity=extra.get("validity", "unassessed"),
            )
            for message_id, name, body, time, internal in messages:
                ComplaintMessage.objects.create(
                    public_id=f"{public_id}-{message_id}",
                    complaint=complaint,
                    author=author if name == "author" else by_name.get(name) if name else None,
                    body=body,
                    internal=internal,
                    sent_at=at(raised, time),
                )
        return Complaint.objects.count()
