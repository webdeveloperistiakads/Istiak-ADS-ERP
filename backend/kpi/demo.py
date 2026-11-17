"""Dev-only KPI seed mirroring frontend/src/lib/api/mock/data/work.ts, rahim.ts and
mock/work-store.ts (rules R1-R9, the applied ledger, legacy + two pending candidates).

Every rule-sourced ledger row gets an approved legacy candidate, as the mock's
`legacyCandidate` does, so "only approved candidates reach the ledger" holds for seed data.
"""

import datetime as dt
from decimal import Decimal

from accounts.models import User
from attendance.models import OvertimeEntry
from core.tenancy import tenant_context
from kpi.models import (
    AutomaticEvent,
    KpiCandidate,
    KpiDecision,
    KpiRule,
    KpiRuleDepartment,
    KpiRuleVersion,
    PointEntry,
)
from kpi.services import rule_dto
from people import demo_data
from people.models import Department, Employee

# (id, name, event, condition, threshold, direction, points, departments, maxPerDay, enabled)
RULES = [
    ("R1", "Late check-in", "check_in", "late_minutes", 10, "deduct", 1, [], 1, True),
    ("R2", "Early leave", "check_out", "early_minutes", 15, "deduct", 1, [], 1, False),
    ("R3", "Perfect attendance week", "check_in", "on_time_days", 6, "reward", 5, [], 5, True),
    ("R4", "Task done early", "task_completed", "hours_early", 24, "reward", 2, [], 6, True),
    ("R5", "Task overdue", "task_overdue", "overdue_days", 1, "deduct", 1, [], 3, True),
    (
        "R6",
        "Daily report on time",
        "report_submitted",
        "report_on_time",
        1,
        "reward",
        1,
        [],
        1,
        True,
    ),
    ("R7", "Daily report missing", "report_missing", "report_missing", 1, "deduct", 1, [], 1, True),
    (
        "R8",
        "Overtime approved",
        "overtime_approved",
        "approved_hours",
        1,
        "reward",
        1,
        ["video-editing", "web-development"],
        3,
        True,
    ),
    (
        "R9",
        "First-review approval",
        "task_completed",
        "first_review",
        1,
        "reward",
        3,
        ["graphic-design", "digital-marketing"],
        3,
        True,
    ),
]

MANUAL = ("manual", None)

# Rahim (IA-1024), newest first; ids P-1024-14 ... P-1024-01 as in the mock.
RAHIM = [
    ("2026-11-10", 3, "Client praised monthly report — Padma Travels", None),
    ("2026-11-10", 1, "Daily reports on time, 8–10 Nov", "Report on time"),
    ("2026-11-09", -1, "Late check-in 10:12 AM", "Late check-in"),
    ("2026-11-09", -1, "Task overdue 1 day — Padma Travels banner set", "Task overdue"),
    ("2026-11-09", 2, "Helped teammate finish Nodi Fashion product feed", None),
    ("2026-11-09", 2, "Task done early — Shapla Foods carousel copy", "Task done early"),
    ("2026-11-07", 2, "Overtime 2h approved — winter campaign launch", "Overtime approved"),
    ("2026-11-07", 1, "Daily reports on time, week of 1–7 Nov", "Report on time"),
    ("2026-11-05", -1, "Late check-in 10:14 AM", "Late check-in"),
    ("2026-11-05", -1, "Daily report missing for 5 Nov", "Report missing"),
    ("2026-11-05", 2, "Task done early — Padma Travels audience research", "Task done early"),
    (
        "2026-11-04",
        3,
        "Client approved creative on first review — Meghna Textiles",
        "First-review approval",
    ),
    ("2026-11-03", -1, "Late check-in 10:18 AM", "Late check-in"),
    ("2026-11-02", 2, "Task done 1 day early — Shapla Foods ad set", "Task done early"),
]

# organization.ts summaryRows (earned, deducted) for November, Rahim excluded.
SUMMARIES = [
    ("IA-1001", 24, 0),
    ("IA-1002", 21, 0),
    ("IA-1003", 20, 1),
    ("IA-1007", 14, 2),
    ("IA-1009", 10, 0),
    ("IA-1011", 10, 4),
    ("IA-1013", 9, 0),
    ("IA-1015", 10, 2),
    ("IA-1019", 3, 5),
    ("IA-1028", 0, 0),
]

# Approved overtime awards that are part of month-to-date totals (seededOvertime).
# (point id, employee, date, points, reason, linked overtime public id or None)
OVERTIME_AWARDS = [
    ("SEED-OT-5", "IA-1002", "2026-11-08", 2, "Shapla Foods reel — rough cut", "OT-5"),
    ("SEED-OT-7", "IA-1007", "2026-11-07", 2, "Padma Travels server migration", "OT-7"),
    ("SEED-OT-9", "IA-1001", "2026-11-07", 1, "Meghna Textiles key visual", "OT-9"),
    ("SEED-OT-10", "IA-1003", "2026-11-10", 3, "Campaign delivery and client revisions", None),
    ("SEED-OT-11", "IA-1009", "2026-11-10", 3, "Campaign delivery and client revisions", None),
    ("SEED-OT-12", "IA-1011", "2026-11-10", 3, "Campaign delivery and client revisions", None),
    ("SEED-OT-13", "IA-1013", "2026-11-10", 2, "Campaign delivery and client revisions", None),
]

EXAMPLES = [
    (
        "IA-1002",
        2,
        "16:42",
        "Task done 1 day before deadline — Shapla Foods reel",
        "Task done early",
    ),
    ("IA-1003", 3, "14:15", "Client approved creative on first review", "First-review approval"),
    ("IA-1019", -1, "10:31", "Late check-in 10:31 AM (office 10:00)", "Late check-in"),
    ("IA-1011", -1, "10:24", "Late check-in 9:54 AM (office 9:30)", "Late check-in"),
]

PENDING = [
    (
        "demo-kpi-positive",
        "demo-task-completion",
        "R4",
        "Task done early",
        2,
        "Retargeting task delivered before deadline",
        "04:30",
    ),
    (
        "demo-kpi-negative",
        "demo-late-review",
        "R1",
        "Late check-in",
        -1,
        "Late check-in awaiting review",
        "04:40",
    ),
]
MOCK_TODAY = "2026-11-10"


def mock_ledger() -> list[dict]:
    """The mock's initialWork().points, computed the same way."""
    rows = [
        {
            "id": f"P-1024-{len(RAHIM) - i:02d}",
            "employee": "IA-1024",
            "date": date,
            "points": points,
            "reason": reason,
            "rule": rule,
        }
        for i, (date, points, reason, rule) in enumerate(RAHIM)
    ]
    rows[6]["overtime"] = "OT-6"  # Rahim's approved 7 Nov overtime
    for code, earned, deducted in SUMMARIES:
        if earned:
            rows.append(
                {
                    "id": f"BASE+{code}",
                    "employee": code,
                    "date": "2026-11-08",
                    "points": earned,
                    "reason": "November KPI rewards",
                    "rule": "Task done early",
                }
            )
        if deducted:
            rows.append(
                {
                    "id": f"BASE-{code}",
                    "employee": code,
                    "date": "2026-11-09",
                    "points": -deducted,
                    "reason": "November KPI deductions",
                    "rule": "Late check-in",
                }
            )
    rows.append(
        {
            "id": "P-TR",
            "employee": "IA-1016",
            "date": "2026-11-08",
            "points": 5,
            "reason": "Client delivery and report quality",
            "rule": None,
        }
    )
    by_id = {r["id"]: r for r in rows}
    for pid, code, date, points, reason, ot in OVERTIME_AWARDS:
        if f"BASE+{code}" in by_id:
            by_id[f"BASE+{code}"]["points"] -= points
        rows.append(
            {
                "id": pid,
                "employee": code,
                "date": date,
                "points": points,
                "reason": reason,
                "rule": "Overtime approved",
                "overtime": ot,
            }
        )
    for code, points, time, reason, rule in EXAMPLES:
        balance = by_id.get(f"BASE{'+' if points > 0 else '-'}{code}")
        if balance:
            balance["points"] -= points
        rows.append(
            {
                "id": f"EX-{code}",
                "employee": code,
                "date": MOCK_TODAY,
                "time": time,
                "points": points,
                "reason": reason,
                "rule": rule,
            }
        )
    for spec in demo_data.EMPLOYEES[11:]:
        rows.append(
            {
                "id": f"OCT-{spec[0]}",
                "employee": spec[0],
                "date": "2026-10-25",
                "points": 2,
                "reason": "October client delivery",
                "rule": "Task done early",
            }
        )
    # Payroll history in mock/data/admin-c.ts, kept in the same approved ledger.
    for index, (month, earned, deducted) in enumerate(
        [("08", 14, 2), ("09", 11, 4), ("10", 24, 3)]
    ):
        for suffix, points, reason in [
            ("", earned, "Approved monthly KPI rewards"),
            ("-D", -deducted, "Monthly KPI deductions"),
        ]:
            rows.append(
                {
                    "id": f"H-{index}{suffix}",
                    "employee": "IA-1024",
                    "date": f"2026-{month}-28",
                    "points": points,
                    "reason": reason,
                    "rule": reason,
                }
            )
    return [r for r in rows if r["points"] != 0]


def clear_kpi(company) -> None:
    """Remove KPI rows before attendance reseeds overtime (QuerySet.delete skips the
    append-only model guard; dev seed only)."""
    cid = company.company_id
    PointEntry.all_companies.filter(company_id=cid, adjusts_entry__isnull=False).delete()
    for model in (PointEntry, KpiDecision, KpiCandidate, AutomaticEvent, KpiRuleVersion):
        model.all_companies.filter(company_id=cid).delete()
    KpiRuleDepartment.all_companies.filter(company_id=cid).delete()
    KpiRule.all_companies.filter(company_id=cid).delete()


def seed_kpi(company) -> tuple[int, int, int]:
    cid = company.company_id
    admin = User.objects.get(username="sadia.karim")
    employees = {e.employee_code: e for e in Employee.all_companies.filter(company_id=cid)}
    departments = {d.public_id: d for d in Department.all_companies.filter(company_id=cid)}
    rules = {}
    for rid, name, event, cond, thr, direction, pts, depts, cap, enabled in RULES:
        rule = KpiRule.all_companies.create(
            company_id=cid,
            public_id=rid,
            name=name,
            event=event,
            condition=cond,
            threshold=Decimal(thr),
            direction=direction,
            points=pts,
            max_per_day=cap,
            enabled=enabled,
        )
        for dept in depts:
            KpiRuleDepartment.all_companies.create(
                company_id=cid, rule=rule, department=departments[dept]
            )
        with tenant_context(company):
            snapshot = rule_dto(rule)
        KpiRuleVersion.all_companies.create(
            company_id=cid, rule=rule, version=1, snapshot=snapshot, actor_user=admin
        )
        rules[name] = rule
    by_name = {r.name: r for r in rules.values()}

    ledger = mock_ledger()
    for row in ledger:
        employee = employees[row["employee"]]
        day = dt.date.fromisoformat(row["date"])
        stamp = dt.datetime.combine(day, dt.time(4), tzinfo=dt.UTC)
        candidate = None
        if row["rule"]:
            rule = by_name.get(row["rule"])
            key = f"overtime:{row['overtime']}" if row.get("overtime") else f"legacy:{row['id']}"
            event = AutomaticEvent.all_companies.create(
                company_id=cid,
                public_id=key,
                employee=employee,
                event_date=day,
                event=rule.event if rule else "check_in",
                condition=rule.condition if rule else "late_minutes",
                value=Decimal(abs(row["points"])),
            )
            candidate = KpiCandidate.all_companies.create(
                company_id=cid,
                public_id=f"legacy:{row['id']}",
                employee=employee,
                automatic_event=event,
                rule=rule,
                rule_key=rule.public_id if rule else f"legacy:{row['rule']}",
                rule_version="legacy",
                rule_name=row["rule"],
                event_date=day,
                proposed_points=row["points"],
                reason=row["reason"][:200],
                status="approved",
                decided_by=admin,
                decided_at=stamp,
                decision_reason="",
            )
            KpiDecision.all_companies.create(
                company_id=cid, candidate=candidate, status="approved", actor_user=admin
            )
        PointEntry.all_companies.create(
            company_id=cid,
            public_id=row["id"],
            employee=employee,
            entry_date=day,
            entry_time=dt.time.fromisoformat(row["time"]) if row.get("time") else None,
            points=row["points"],
            reason=row["reason"][:200],
            source_kind="rule" if row["rule"] else "manual",
            rule_name=row["rule"] or "",
            by_name="" if row["rule"] else admin.full_name,
            created_by=admin,
            candidate=candidate,
        )
        if row.get("overtime"):
            OvertimeEntry.all_companies.filter(company_id=cid, public_id=row["overtime"]).update(
                kpi_status="approved", awarded=row["points"]
            )

    today = dt.date.fromisoformat(MOCK_TODAY)
    for cid_, event_key, rid, name, points, reason, time in PENDING:
        event = AutomaticEvent.all_companies.create(
            company_id=cid,
            public_id=event_key,
            employee=employees["IA-1024"],
            event_date=today,
            event=rules[name].event,
            condition=rules[name].condition,
            value=Decimal(1),
        )
        candidate = KpiCandidate.all_companies.create(
            company_id=cid,
            public_id=cid_,
            employee=employees["IA-1024"],
            automatic_event=event,
            rule=rules[name],
            rule_key=rid,
            rule_version="1",
            rule_name=name,
            event_date=today,
            proposed_points=points,
            reason=reason,
        )
        created = dt.datetime.combine(today, dt.time.fromisoformat(time), tzinfo=dt.UTC)
        KpiCandidate.all_companies.filter(pk=candidate.pk).update(created_at=created)
    # Approved overtime no rule matched (R8 is limited to two departments): no KPI proposal.
    OvertimeEntry.all_companies.filter(
        company_id=cid, status="approved", kpi_status="pending"
    ).update(kpi_status="")
    return len(rules), len(ledger), len(PENDING)
