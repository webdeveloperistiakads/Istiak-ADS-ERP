import type { WorkData, WorkTask, KpiRule, OvertimeEntry } from "@/lib/api/work-types";
import { employees, monthlySummaries } from "./organization";
import { rahimAttendance, rahimPoints } from "./rahim";
import { toMinutes } from "@/lib/payroll";
import { MOCK_SYNC_TIME } from "@/lib/clock";
const taskRows: [string, string, string, string, WorkTask["status"], WorkTask["priority"]][] = [
  [
    "Retargeting audience setup",
    "Meghna Textiles",
    "IA-1024",
    "2026-11-12",
    "pending",
    "medium"
  ],
  [
    "Booking page bug fixes",
    "Padma Travels",
    "IA-1007",
    "2026-11-14",
    "pending",
    "high"
  ],
  [
    "Blog: 10 winter offer ideas",
    "Shapla Foods",
    "IA-1009",
    "2026-11-15",
    "pending",
    "low"
  ],
  [
    "Winter reel — final cut",
    "Shapla Foods",
    "IA-1002",
    "2026-11-11",
    "in_progress",
    "high"
  ],
  [
    "Festive banners ×6",
    "Meghna Textiles",
    "IA-1001",
    "2026-11-12",
    "in_progress",
    "medium"
  ],
  [
    "Winter campaign ad sets",
    "Shapla Foods",
    "IA-1024",
    "2026-11-11",
    "in_progress",
    "high"
  ],
  [
    "Carousel ad copy",
    "Shapla Foods",
    "IA-1024",
    "2026-11-09",
    "done",
    "medium"
  ],
  [
    "Logo animation 5s",
    "Nodi Fashion",
    "IA-1019",
    "2026-11-08",
    "done",
    "low"
  ],
  [
    "Landing page — hero section",
    "Meghna Textiles",
    "IA-1015",
    "2026-11-07",
    "done",
    "medium"
  ],
  [
    "Pixel event check",
    "Nodi Fashion",
    "IA-1024",
    "2026-11-10",
    "blocked",
    "high"
  ],
  [
    "Product shoot edit",
    "Padma Travels",
    "IA-1016",
    "2026-11-08",
    "blocked",
    "medium"
  ],
];
// Rahim Uddin's own list from the "My tasks" page of the PDF.
taskRows.push(
  ["Weekly performance report", "Padma Travels", "IA-1024", "2026-11-14", "pending", "medium"],
  ["Budget reallocation proposal", "Shapla Foods", "IA-1024", "2026-11-15", "pending", "medium"],
  ["Competitor ad library scan", "Meghna Textiles", "IA-1024", "2026-11-17", "pending", "low"],
  ["Banner set — late fix", "Padma Travels", "IA-1024", "2026-11-08", "in_progress", "high"],
);

// Details the employee sees on a task: who assigned it, a short note, a deadline time.
const taskDetails: Record<string, Partial<WorkTask>> = {
  "Pixel event check": {
    assignedBy: "Farhana Akter",
    note: "Waiting for website admin access",
    dueTime: "18:00",
  },
  "Winter campaign ad sets": {
    assignedBy: "Farhana Akter",
    note: "4 of 6 ad sets live",
    dueTime: "18:00",
  },
  "Retargeting audience setup": {
    assignedBy: "Farhana Akter",
    note: "Lookalike + site visitors",
  },
  "Weekly performance report": {
    assignedBy: "Sadia Karim",
    note: "Template in Drive",
  },
  "Budget reallocation proposal": {
    assignedBy: "Farhana Akter",
    note: "Move 20% to reels",
  },
  "Competitor ad library scan": {
    assignedBy: "Farhana Akter",
    note: "10 brands",
  },
  "Banner set — late fix": {
    assignedBy: "Nusrat Jahan",
    note: "Overdue since 9 Nov · −1 point",
  },
  // Finished a day before the deadline ("Task done early" in Rahim's points).
  "Carousel ad copy": {
    assignedBy: "Farhana Akter",
    completed: "2026-11-08",
  },
};

const tasks: WorkTask[] = taskRows.map(([title, client, employeeId, due, status, priority], i) => ({
  id: `TASK-${i + 1}`,
  title,
  client,
  employeeId,
  due,
  status,
  priority,
  ...(status === "done" ? { completed: due } : {}),
  ...taskDetails[title],
}));

// Filler rows complete the board totals from the admin PDF (14 / 11 / 9 / 4, 4 overdue).
// Rahim's list is complete above, so fillers go to everyone else.
const fillerAssignees = employees.filter((employee) => employee.id !== "IA-1024");
const OVERDUE_TOTAL = 4;
const isOverdue = (task: WorkTask) => task.status !== "done" && task.due < "2026-11-10";

for (const [status, count] of [
  ["pending", 14],
  ["in_progress", 11],
  ["done", 9],
  ["blocked", 4],
] as const) {
  while (tasks.filter((task) => task.status === status).length < count) {
    const i = tasks.length;
    const needsOverdue = status !== "done" && tasks.filter(isOverdue).length < OVERDUE_TOTAL;
    tasks.push({
      id: `TASK-${i + 1}`,
      title: [
        "Monthly campaign review",
        "Product creative variants",
        "Client feedback revisions",
        "Landing page QA",
      ][i % 4],
      client: ["Padma Travels", "Nodi Fashion", "Meghna Textiles"][i % 3],
      employeeId: fillerAssignees[i % fillerAssignees.length].id,
      due: needsOverdue ? "2026-11-09" : "2026-11-20",
      status,
      priority: "medium",
    });
  }
}
const rules: KpiRule[] = [
  {
    id: "R1",
    name: "Late check-in",
    event: "check_in",
    condition: "late_minutes",
    threshold: 10,
    direction: "deduct",
    points: 1,
    departmentIds: [],
    maxPerDay: 1,
    enabled: true
  },
  {
    id: "R2",
    name: "Early leave",
    event: "check_out",
    condition: "early_minutes",
    threshold: 15,
    direction: "deduct",
    points: 1,
    departmentIds: [],
    maxPerDay: 1,
    enabled: false
  },
  {
    id: "R3",
    name: "Perfect attendance week",
    event: "check_in",
    condition: "on_time_days",
    threshold: 6,
    direction: "reward",
    points: 5,
    departmentIds: [],
    maxPerDay: 5,
    enabled: true
  },
  {
    id: "R4",
    name: "Task done early",
    event: "task_completed",
    condition: "hours_early",
    threshold: 24,
    direction: "reward",
    points: 2,
    departmentIds: [],
    maxPerDay: 6,
    enabled: true
  },
  {
    id: "R5",
    name: "Task overdue",
    event: "task_overdue",
    condition: "overdue_days",
    threshold: 1,
    direction: "deduct",
    points: 1,
    departmentIds: [],
    maxPerDay: 3,
    enabled: true
  },
  {
    id: "R6",
    name: "Daily report on time",
    event: "report_submitted",
    condition: "report_on_time",
    threshold: 1,
    direction: "reward",
    points: 1,
    departmentIds: [],
    maxPerDay: 1,
    enabled: true
  },
  {
    id: "R7",
    name: "Daily report missing",
    event: "report_missing",
    condition: "report_missing",
    threshold: 1,
    direction: "deduct",
    points: 1,
    departmentIds: [],
    maxPerDay: 1,
    enabled: true
  },
  {
    id: "R8",
    name: "Overtime approved",
    event: "overtime_approved",
    condition: "approved_hours",
    threshold: 1,
    direction: "reward",
    points: 1,
    departmentIds: ["video-editing", "web-development"],
    maxPerDay: 3,
    enabled: true
  },
  {
    id: "R9",
    name: "First-review approval",
    event: "task_completed",
    condition: "first_review",
    threshold: 1,
    direction: "reward",
    points: 3,
    departmentIds: ["graphic-design", "digital-marketing"],
    maxPerDay: 3,
    enabled: true
  },
];
const otRows: [string, string, string, string, string, OvertimeEntry["status"]][] = [
  [
    "IA-1002",
    "2026-11-09",
    "19:00",
    "20:30",
    "Shapla Foods reel — client revisions",
    "pending"
  ],
  [
    "IA-1015",
    "2026-11-09",
    "20:00",
    "21:15",
    "Meghna Textiles landing page deploy",
    "pending"
  ],
  [
    "IA-1001",
    "2026-11-09",
    "19:00",
    "19:42",
    "Festive banners ×6",
    "pending"
  ],
  [
    "IA-1019",
    "2026-11-08",
    "19:00",
    "21:05",
    "Nodi Fashion logo animation",
    "pending"
  ],
  [
    "IA-1002",
    "2026-11-08",
    "19:00",
    "21:40",
    "Shapla Foods reel — rough cut",
    "approved"
  ],
  [
    "IA-1024",
    "2026-11-07",
    "19:00",
    "21:00",
    "Winter campaign launch monitoring",
    "approved"
  ],
  [
    "IA-1007",
    "2026-11-07",
    "20:00",
    "22:10",
    "Padma Travels server migration",
    "approved"
  ],
  [
    "IA-1003",
    "2026-11-07",
    "19:00",
    "20:05",
    "Client call (no linked task)",
    "rejected"
  ],
  [
    "IA-1001",
    "2026-11-07",
    "19:00",
    "20:20",
    "Meghna Textiles key visual",
    "approved"
  ],
];
const overtime: OvertimeEntry[] = otRows.map(([employeeId, date, officeEnd, checkOut, reason, status], i) => ({
  id: `OT-${i + 1}`,
  employeeId,
  date,
  officeEnd,
  checkOut,
  reason,
  status,
  awarded: status === "approved" ? Math.min(3, Math.floor((toMinutes(checkOut) - toMinutes(officeEnd)) / 60)) : 0
}));
// Additional fictional rows complete the PDF's 19 entries without hard-coded screen totals.
for (let i = 0;i < 10;i++) {
  const e = employees[[
    2,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    0,
    1
  ][i]];
  const minutes = [
    180,
    180,
    180,
    120,
    180,
    180,
    180,
    180,
    231,
    292
  ][i];
  const end = toMinutes(e.officeEnd) + minutes;
  overtime.push({
    id: `OT-${i + 10}`,
    employeeId: e.id,
    date: i < 8 ? "2026-11-10" : "2026-11-08",
    officeEnd: e.officeEnd,
    checkOut: `${Math.floor(end / 60).toString().padStart(2, "0")}:${(end % 60).toString().padStart(2, "0")}`,
    reason: "Campaign delivery and client revisions",
    status: i < 4 ? "approved" : "rejected",
    awarded: 0
  });
}

export function initialWork(): WorkData {
  const punch: Record<string, [string?, string?]> = {
    "IA-1001": ["09:48", "19:42"],
    "IA-1002": ["09:55", "20:30"],
    "IA-1011": ["09:51", "18:34"],
    "IA-1024": ["10:12", "19:05"],
    "IA-1003": ["10:13", "18:20"],
    "IA-1007": ["10:58", "19:34"],
    "IA-1013": ["09:59", "19:01"],
    "IA-1015": ["10:52", "21:15"],
    "IA-1009": [],
    "IA-1016": [],
  };
  const attendance = employees.flatMap((e) => Array.from({
    length: 10
  }, (_, i) => {
    const date = `2026-11-${String(i + 1).padStart(2, "0")}`;
    if (e.id === "IA-1024")
      return structuredClone(rahimAttendance.find((r) => r.date === date)!);
    if (date === "2026-11-06")
      return {
        employeeId: e.id,
        date,
        status: "weekly_off" as const
      };
    if (date === "2026-11-09" && punch[e.id]) {
      const [checkIn, checkOut] = punch[e.id];
      return {
        employeeId: e.id,
        date,
        checkIn,
        checkOut,
        status: !checkIn ? (e.status === "on_leave" ? "leave" as const : "absent" as const) : "on_time" as const
      };
    }
    if (e.status === "on_leave")
      return {
        employeeId: e.id,
        date,
        status: "leave" as const
      };
    const lateDates: Record<string, number[]> = {
      "IA-1002": [2],
      "IA-1011": [2],
      "IA-1013": [3],
      "IA-1019": [
        0,
        2,
        4
      ],
      "IA-1016": [4]
    };
    const historicalLate = lateDates[e.id]?.includes(i);
    const lateMinute = toMinutes(e.officeStart) + (historicalLate ? 14 : 24);
    return {
      employeeId: e.id,
      date,
      status: e.todayStatus === "absent" ? "absent" as const : "on_time" as const,
      checkIn: e.todayStatus === "absent" ? undefined : (historicalLate || e.todayStatus === "late" && i === 9 ? `${Math.floor(lateMinute / 60).toString().padStart(2, "0")}:${(lateMinute % 60).toString().padStart(2, "0")}` : e.officeStart),
      checkOut: i === 9 ? undefined : e.officeEnd
    };
  }));
  const points = structuredClone(rahimPoints);
  for (const s of monthlySummaries.filter((s) => s.employeeId !== "IA-1024")) {
    if (s.pointsEarned)
      points.push({
        id: `BASE+${s.employeeId}`,
        employeeId: s.employeeId,
        date: "2026-11-08",
        points: s.pointsEarned,
        reason: "November KPI rewards",
        source: {
          kind: "rule",
          ruleName: "Task done early"
        }
      });
    if (s.pointsDeducted)
      points.push({
        id: `BASE-${s.employeeId}`,
        employeeId: s.employeeId,
        date: "2026-11-09",
        points: -s.pointsDeducted,
        reason: "November KPI deductions",
        source: {
          kind: "rule",
          ruleName: "Late check-in"
        }
      });
  }
  points.push({
    id: "P-TR",
    employeeId: "IA-1016",
    date: "2026-11-08",
    points: 5,
    reason: "Client delivery and report quality",
    source: {
      kind: "manual",
      by: "Sadia Karim"
    }
  });
  const scores: Record<string, number> = {
    "IA-1002": 92,
    "IA-1001": 90,
    "IA-1003": 87,
    "IA-1015": 84,
    "IA-1024": 81,
    "IA-1013": 79,
    "IA-1007": 76,
    "IA-1009": 74,
    "IA-1011": 68,
    "IA-1016": 62,
    "IA-1019": 54
  };
  const seededOvertime = structuredClone(overtime);
  const approvedMinutes = new Map<string, number>();
  for (const row of seededOvertime) {
    if (row.status !== "approved")
      continue;
    const key = row.employeeId + row.date,
      previous = approvedMinutes.get(key) ?? 0;
    const minutes = toMinutes(row.checkOut) - toMinutes(row.officeEnd);
    row.awarded = Math.min(3, Math.floor((previous + minutes) / 60)) - Math.min(3, Math.floor(previous / 60));
    approvedMinutes.set(key, previous + minutes);
  }
  // Approved awards are part of the month-to-date totals, not extra rewards.
  for (const row of seededOvertime.filter((r) => r.awarded > 0 && r.employeeId !== "IA-1024")) {
    const balance = points.find((p) => p.id === `BASE+${row.employeeId}`);
    if (balance)
      balance.points -= row.awarded;
    points.push({
      id: "SEED-" + row.id,
      employeeId: row.employeeId,
      date: row.date,
      points: row.awarded,
      reason: row.reason,
      source: {
        kind: "rule",
        ruleName: "Overtime approved"
      }
    });
  }
  const examples = [
    {
      employeeId: "IA-1002",
      points: 2,
      time: "16:42",
      reason: "Task done 1 day before deadline — Shapla Foods reel",
      ruleName: "Task done early"
    },
    {
      employeeId: "IA-1003",
      points: 3,
      time: "14:15",
      reason: "Client approved creative on first review",
      ruleName: "First-review approval"
    },
    {
      employeeId: "IA-1019",
      points: -1,
      time: "10:31",
      reason: "Late check-in 10:31 AM (office 10:00)",
      ruleName: "Late check-in"
    },
    {
      employeeId: "IA-1011",
      points: -1,
      time: "10:24",
      reason: "Late check-in 9:54 AM (office 9:30)",
      ruleName: "Late check-in"
    },
  ];
  for (const example of examples) {
    const balance = points.find((p) => p.id === `BASE${example.points > 0 ? "+" : "-"}${example.employeeId}`);
    if (balance)
      balance.points -= example.points;
    points.push({
      id: "EX-" + example.employeeId,
      employeeId: example.employeeId,
      date: "2026-11-10",
      time: example.time,
      points: example.points,
      reason: example.reason,
      source: {
        kind: "rule",
        ruleName: example.ruleName
      }
    });
  }
  for (const e of employees.slice(11))
    points.push({
      id: "OCT-" + e.id,
      employeeId: e.id,
      date: "2026-10-25",
      points: 2,
      reason: "October client delivery",
      source: {
        kind: "rule",
        ruleName: "Task done early"
      }
    });
  return structuredClone({
    tasks,
    attendance,
    overtime: seededOvertime,
    rules,
    points: points.filter((p) => p.points !== 0),
    lastSync: MOCK_SYNC_TIME,
    events: [
      ...Array.from({
        length: 13
      }, (_, i) => ({
        id: `EV-L${i}`,
        employeeId: employees[i % 8].id,
        date: i < 8 ? "2026-11-03" : "2026-11-05",
        event: "check_in" as const,
        condition: "late_minutes" as const,
        value: 12 + i
      })),
      ...rules.filter((r) => r.id !== "R1").map((r, i) => ({
        id: `EV-${r.id}`,
        employeeId: employees[i].id,
        date: "2026-11-04",
        event: r.event,
        condition: r.condition,
        value: r.threshold + 1
      })),
    ],
    productivity: employees.flatMap((e, i) => [
      "2026-10-25",
      "2026-11-04",
      "2026-11-10"
    ].map((date, j) => ({
      employeeId: e.id,
      date,
      score: Math.max(0, (scores[e.id] ?? 50 + i % 10) - (2 - j) * 2),
      previousRank: i + 2,
      insight: i === 0 ? "11 creatives approved first time; zero late days." : i === 1 ? "Delivered 2 reels a day early; reports are clear and specific." : "Mock task delivery, attendance and report quality."
    })))
  });
}
