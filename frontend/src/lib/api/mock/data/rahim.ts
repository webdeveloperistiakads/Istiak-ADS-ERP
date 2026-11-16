import type { AttendanceRecord, PointEntry, PointSource } from "@/types";

// Rahim Uddin (IA-1024) is the employee every non-admin mock login lands on.
// Records copied from the PDF: My points, Salary breakdown, Attendance & overtime.

const rule = (ruleName: string): PointSource => ({ kind: "rule", ruleName });
const manual: PointSource = { kind: "manual", by: "Sadia Karim" };

const pointRows: [date: string, points: number, reason: string, source: PointSource][] = [
  ["2026-11-10", 3, "Client praised monthly report — Padma Travels", manual],
  ["2026-11-10", 1, "Daily reports on time, 8–10 Nov", rule("Report on time")],
  ["2026-11-09", -1, "Late check-in 10:12 AM", rule("Late check-in")],
  ["2026-11-09", -1, "Task overdue 1 day — Padma Travels banner set", rule("Task overdue")],
  ["2026-11-09", 2, "Helped teammate finish Nodi Fashion product feed", manual],
  ["2026-11-09", 2, "Task done early — Shapla Foods carousel copy", rule("Task done early")],
  ["2026-11-07", 2, "Overtime 2h approved — winter campaign launch", rule("Overtime approved")],
  ["2026-11-07", 1, "Daily reports on time, week of 1–7 Nov", rule("Report on time")],
  ["2026-11-05", -1, "Late check-in 10:14 AM", rule("Late check-in")],
  ["2026-11-05", -1, "Daily report missing for 5 Nov", rule("Report missing")],
  ["2026-11-05", 2, "Task done early — Padma Travels audience research", rule("Task done early")],
  [
    "2026-11-04",
    3,
    "Client approved creative on first review — Meghna Textiles",
    rule("First-review approval"),
  ],
  ["2026-11-03", -1, "Late check-in 10:18 AM", rule("Late check-in")],
  ["2026-11-02", 2, "Task done 1 day early — Shapla Foods ad set", rule("Task done early")],
];

export const rahimPoints: PointEntry[] = pointRows.map(([date, points, reason, source], index) => ({
  id: `P-1024-${String(pointRows.length - index).padStart(2, "0")}`,
  employeeId: "IA-1024",
  date,
  points,
  reason,
  source,
}));

const dayRows: [
  date: string,
  status: AttendanceRecord["status"],
  checkIn?: string,
  checkOut?: string,
  overtimeMinutes?: number,
][] = [
  ["2026-11-10", "on_time", "09:52"],
  ["2026-11-09", "late", "10:12", "19:05"],
  ["2026-11-08", "leave"],
  ["2026-11-07", "on_time", "09:50", "21:00", 120],
  ["2026-11-06", "weekly_off"],
  ["2026-11-05", "late", "10:14", "19:02"],
  ["2026-11-04", "on_time", "09:55", "21:30", 150],
  ["2026-11-03", "late", "10:18", "19:10"],
  ["2026-11-02", "on_time", "09:49", "19:04"],
  ["2026-11-01", "on_time", "09:53", "19:01"],
];

export const rahimAttendance: AttendanceRecord[] = dayRows.map(
  ([date, status, checkIn, checkOut, overtimeMinutes]) => ({
    employeeId: "IA-1024",
    date,
    status,
    checkIn,
    checkOut,
    overtimeMinutes,
  }),
);
