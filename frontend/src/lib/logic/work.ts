import { isLate, minutesAfterStart, toMinutes, pointsToBdt, DEFAULT_SALARY_POLICY } from "@/lib/payroll";
import { MOCK_MONTH } from "@/lib/clock";
import type { AttendanceRecord, Employee, SalaryPolicy } from "@/types";
import type {
  KpiRule,
  MockEvent,
  OvertimeEntry,
  RankedEmployee,
  WorkData,
  WorkTask,
} from "@/lib/api/work-types";

export const statuses = ["pending", "in_progress", "done", "blocked"] as const;

export function taskCounts(tasks: WorkTask[]) {
  return Object.fromEntries(statuses.map((s) => [s, tasks.filter((t) => t.status === s).length])) as Record<
    (typeof statuses)[number],
    number
  >;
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
  today = "2026-11-10",
) {
  return tasks.filter(
    (task) =>
      (!filter.search ||
        (task.title + " " + task.client).toLowerCase().includes(filter.search.trim().toLowerCase())) &&
      (filter.employeeId === "all" || task.employeeId === filter.employeeId) &&
      (filter.departmentId === "all" ||
        employees.find((e) => e.id === task.employeeId)?.departmentId === filter.departmentId) &&
      (filter.due === "all" ||
        (filter.due === "today"
          ? task.due === today
          : task.due >= "2026-11-07" && task.due <= "2026-11-13")) &&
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

export function periodContains(date: string, period: string) {
  return (
    period === "all" ||
    (period === "weekly" ? date >= "2026-11-07" && date <= "2026-11-13" : date.startsWith(MOCK_MONTH))
  );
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
  from = "2026-10-31",
  to = "2026-11-06",
  policy: SalaryPolicy = DEFAULT_SALARY_POLICY,
) {
  const used = new Map<string, number>();
  const seen = new Set<string>();
  const rows: {
    ruleId: string;
    employeeId: string;
    date: string;
    points: number;
  }[] = [];
  for (const event of [...events].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    if (event.date < from || event.date > to || seen.has(event.id)) continue;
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
  };
}

export function rankEmployees(
  employees: Employee[],
  data: WorkData,
  metric: "kpi" | "productivity",
  period: string,
): RankedEmployee[] {
  return employees
    .map((employee) => {
      const scores = data.productivity.filter(
        (r) => r.employeeId === employee.id && periodContains(r.date, period),
      );
      const latest = scores.at(-1);
      return {
        employee,
        rank: 0,
        value:
          metric === "kpi"
            ? data.points
                .filter((p) => p.employeeId === employee.id && periodContains(p.date, period))
                .reduce((sum, p) => sum + p.points, 0)
            : scores.length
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
