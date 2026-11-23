import { isLate, minutesAfterStart, toMinutes, pointsToBdt, DEFAULT_SALARY_POLICY } from "@/lib/payroll";
import { todayDate } from "@/lib/clock";
import { rankKpi } from "./rankings";
import type { AttendanceRecord, Employee, SalaryPolicy } from "@/types";
import type {
  KpiRule,
  MockEvent,
  OvertimeEntry,
  RankedEmployee,
  WorkData,
  WorkTask,
} from "@/lib/api/work-types";
import { addDays, parseDate, toDateString } from "@/lib/format";
import { apiMode } from "@/lib/api/mode";

export const statuses = ["pending", "in_progress", "done", "blocked"] as const;

export const adminKanbanStatuses = [
  "pending_activation",
  "not_started",
  "in_progress",
  "done",
  "declined",
  "blocked",
] as const;

export function taskCounts(tasks: WorkTask[]) {
  return Object.fromEntries(statuses.map((s) => [s, tasks.filter((t) => t.status === s).length])) as Record<
    (typeof statuses)[number],
    number
  >;
}

export function adminTaskCounts(tasks: WorkTask[]) {
  return Object.fromEntries(
    adminKanbanStatuses.map((s) => [s, tasks.filter((t) => t.status === s).length]),
  ) as Record<(typeof adminKanbanStatuses)[number], number>;
}

function startOfWeek(date: string) {
  const value = parseDate(date);
  const day = (value.getDay() + 6) % 7; // Monday
  value.setDate(value.getDate() - day);
  return toDateString(value);
}

export function weekRange(today = todayDate()) {
  if (apiMode === "mock") return { from: "2026-11-07", to: "2026-11-13" };
  const from = startOfWeek(today);
  return { from, to: addDays(from, 6) };
}

export function lastWeekRange(today = todayDate()) {
  if (apiMode === "mock") return { from: "2026-10-31", to: "2026-11-06" };
  const current = startOfWeek(today);
  return { from: addDays(current, -7), to: addDays(current, -1) };
}

export function filterTasks(
  tasks: WorkTask[],
  employees: Employee[],
  filter: {
    search: string;
    employeeId: string;
    departmentId: string;
    due: string;
    overdue: boolean;
  },
  today = todayDate(),
) {
  const week = weekRange(today);
  return tasks.filter(
    (task) =>
      (!filter.search ||
        (task.title + " " + task.client).toLowerCase().includes(filter.search.trim().toLowerCase())) &&
      (filter.employeeId === "all" || task.employeeId === filter.employeeId) &&
      (filter.departmentId === "all" ||
        employees.find((e) => e.id === task.employeeId)?.departmentId === filter.departmentId) &&
      (filter.due === "all" ||
        (filter.due === "today" ? task.due === today : task.due >= week.from && task.due <= week.to)) &&
      (!filter.overdue || (task.status !== "done" && task.due < today)),
  );
}

export function attendanceFlags(record: AttendanceRecord, employee: Employee, policy?: SalaryPolicy) {
  const late =
    record.checkIn &&
    isLate(record.checkIn, employee.officeStart, policy?.graceMinutes ?? employee.graceMinutes ?? 10)
      ? minutesAfterStart(record.checkIn, employee.officeStart)
      : 0;
  const early = record.checkOut ? Math.max(0, toMinutes(employee.officeEnd) - toMinutes(record.checkOut)) : 0;
  const overtime = record.checkOut
    ? Math.max(0, toMinutes(record.checkOut) - toMinutes(employee.officeEnd))
    : 0;
  return {
    late,
    early,
    overtime,
    noPunch: !record.checkIn && record.status !== "leave" && record.status !== "weekly_off",
    worked:
      record.checkIn && record.checkOut
        ? Math.max(0, toMinutes(record.checkOut) - toMinutes(record.checkIn))
        : 0,
  };
}

export function overtimeMinutes(entry: OvertimeEntry) {
  return Math.max(0, toMinutes(entry.checkOut) - toMinutes(entry.officeEnd));
}

export function overtimePoints(minutes: number, alreadyApprovedMinutes = 0) {
  return Math.max(
    0,
    Math.min(3, Math.floor((alreadyApprovedMinutes + Math.max(0, minutes)) / 60)) -
      Math.min(3, Math.floor(alreadyApprovedMinutes / 60)),
  );
}

export function periodContains(date: string, period: string, today = todayDate()) {
  if (period === "all") return true;
  if (period === "weekly") {
    const week = weekRange(today);
    return date >= week.from && date <= week.to;
  }
  return date.startsWith(apiMode === "mock" ? "2026-11" : today.slice(0, 7));
}

export function ruleMatches(rule: KpiRule, event: MockEvent, employees: Employee[]) {
  if (
    !rule.enabled ||
    event.event !== rule.event ||
    event.condition !== rule.condition ||
    (rule.departmentIds.length &&
      !rule.departmentIds.includes(employees.find((e) => e.id === event.employeeId)?.departmentId ?? ""))
  )
    return false;
  return rule.condition === "late_minutes" || rule.condition === "early_minutes"
    ? event.value > rule.threshold
    : event.value >= rule.threshold;
}
/** Preview only: deduplicate event IDs, sort chronologically, apply each employee/day cap. */

export function previewRules(
  rules: KpiRule[],
  events: MockEvent[],
  employees: Employee[],
  from?: string,
  to?: string,
  policy: SalaryPolicy = DEFAULT_SALARY_POLICY,
  today = todayDate(),
) {
  const range = from && to ? { from, to } : lastWeekRange(today);
  const used = new Map<string, number>();
  const seen = new Set<string>();
  const rows: {
    ruleId: string;
    employeeId: string;
    date: string;
    points: number;
  }[] = [];
  for (const event of [...events].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    if (event.date < range.from || event.date > range.to || seen.has(event.id)) continue;
    seen.add(event.id);
    for (const rule of rules) {
      if (!ruleMatches(rule, event, employees)) continue;
      const key = `${rule.id}:${event.employeeId}:${event.date}`;
      const units =
        rule.condition === "approved_hours" || rule.condition === "overdue_days"
          ? Math.floor(event.value)
          : 1;
      const points = Math.min(rule.maxPerDay - (used.get(key) ?? 0), units * rule.points);
      if (points <= 0) continue;
      used.set(key, (used.get(key) ?? 0) + points);
      rows.push({
        ruleId: rule.id,
        employeeId: event.employeeId,
        date: event.date,
        points: points * (rule.direction === "reward" ? 1 : -1),
      });
    }
  }
  return {
    rows,
    fires: rows.length,
    people: new Set(rows.map((r) => r.employeeId)).size,
    points: rows.reduce((sum, r) => sum + r.points, 0),
    salary: pointsToBdt(
      rows.reduce((sum, r) => sum + r.points, 0),
      policy,
    ),
    from: range.from,
    to: range.to,
  };
}

export function rankEmployees(
  employees: Employee[],
  data: WorkData,
  metric: "kpi" | "productivity",
  period: string,
): RankedEmployee[] {
  if (metric === "kpi") return rankKpi(employees, data.points, period, todayDate());
  return employees
    .map((employee) => {
      const scores = data.productivity.filter(
        (r) => r.employeeId === employee.id && periodContains(r.date, period),
      );
      const latest = scores.at(-1);
      return {
        employee,
        rank: 0,
        value: scores.length
          ? period === "all"
            ? Math.round(scores.reduce((sum, r) => sum + r.score, 0) / scores.length)
            : latest!.score
          : 0,
        previousRank: latest?.previousRank,
        insight: latest?.insight,
      };
    })
    .sort((a, b) => b.value - a.value || a.employee.fullName.localeCompare(b.employee.fullName))
    .map((row, i) => ({
      ...row,
      rank: i + 1,
    }));
}
