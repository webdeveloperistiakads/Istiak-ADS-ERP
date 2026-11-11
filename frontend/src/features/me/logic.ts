import { lateRecords, payrollRows, reportStatus, visibleMessages } from "@/features/admin-c/logic";
import { periodContains, rankEmployees } from "@/features/work/logic";
import type { AdminData, Complaint, DailyReport } from "@/lib/api/admin-c-types";
import type {
  ComplaintInput,
  LeaderboardMetric,
  LeaderboardPeriod,
  MyComplaint,
  MyData,
  MySecurity,
} from "@/lib/api/me-types";
import type { PublicEmployee, RankedEmployee, WorkData, WorkTask } from "@/lib/api/work-types";
import { parseDate, toDateString } from "@/lib/format";
import {
  isLate,
  lateDeductionDays,
  latesTowardNextCut,
  minutesAfterStart,
  sumPoints,
  toMinutes,
} from "@/lib/payroll";
import type {
  AttendanceRecord,
  DateString,
  Department,
  Employee,
  JobRole,
  MonthString,
  PointEntry,
  SalaryPolicy,
  TimeString,
  Weekday,
} from "@/types";

const MINUTES_PER_DAY = 24 * 60;
const weekdays: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// ───────────────────────── Dates ─────────────────────────

/** `count` months ending with the month of `today`, oldest first. */
export function recentMonths(today: DateString, count: number): MonthString[] {
  const [year, month] = today.split("-").map(Number);
  const months: MonthString[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const date = new Date(year, month - 1 - back, 1);
    months.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  }
  return months;
}

export function shiftMonth(month: MonthString, by: number): MonthString {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1 + by, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: DateString, to: DateString): number {
  const milliseconds = parseDate(to).getTime() - parseDate(from).getTime();
  return Math.round(milliseconds / (MINUTES_PER_DAY * 60 * 1000));
}

/** 600 → "10:00". */
export function minutesToTime(total: number): TimeString {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function weekdayOf(date: DateString): Weekday {
  return weekdays[parseDate(date).getDay()];
}

// ───────────────────── Employee-only data ─────────────────────

/** Rows that belong to one employee. Every employee screen reads through this. */
export function ownRows<Row extends { employeeId?: string }>(rows: Row[], employeeId: string): Row[] {
  return rows.filter((row) => row.employeeId === employeeId);
}

/** Name, department and avatar only: never salary, username or schedule. */
export function toPublicEmployee(employee: PublicEmployee): PublicEmployee {
  return {
    id: employee.id,
    fullName: employee.fullName,
    departmentId: employee.departmentId,
    avatarTone: employee.avatarTone,
  };
}

/**
 * What one person may see of a complaint: only the author and tagged people
 * see it at all, internal notes are removed, and a hidden author shows as
 * "Anonymous" to tagged people.
 */
export function complaintForViewer(
  complaint: Complaint,
  viewerId: string,
  employees: PublicEmployee[],
  anonymousLabel: string,
): MyComplaint | null {
  const mine = complaint.employeeId === viewerId;
  const tagged = complaint.taggedIds.includes(viewerId);
  if (!mine && !tagged) return null;

  const nameOf = (id?: string) => employees.find((employee) => employee.id === id)?.fullName;
  const realAuthor = nameOf(complaint.employeeId);
  const hidden = !mine && (complaint.hideName || !realAuthor);
  const viewerName = nameOf(viewerId);

  const replies = visibleMessages(complaint.messages, "employee").filter(
    (message) => message.author !== realAuthor && message.author !== viewerName,
  );
  const lastReply = replies.at(-1);

  return {
    id: complaint.id,
    title: complaint.title,
    category: complaint.category,
    status: complaint.status,
    raisedAt: complaint.raisedAt,
    mine,
    authorName: hidden ? anonymousLabel : (realAuthor ?? anonymousLabel),
    taggedNames: complaint.taggedIds.flatMap((id) => nameOf(id) ?? []),
    lastReply: lastReply ? { author: lastReply.author, body: lastReply.body } : undefined,
  };
}

interface MyDataInput {
  employeeId: string;
  employees: Employee[];
  departments: Department[];
  roles: JobRole[];
  /** Work data including earlier months' points. */
  work: WorkData;
  admin: AdminData;
  today: DateString;
  complaintDraft: ComplaintInput | null;
  security: MySecurity;
  anonymousLabel: string;
}

const periods: LeaderboardPeriod[] = ["weekly", "monthly", "all"];
const metrics: LeaderboardMetric[] = ["kpi", "productivity"];
export const SALARY_HISTORY_MONTHS = 4;

/** Builds the employee panel's data for one person from the shared mock store. */
export function selectMyData(input: MyDataInput): MyData | null {
  const { employeeId, employees, work, admin } = input;
  const employee = employees.find((item) => item.id === employeeId);
  if (!employee) return null;

  const publicEmployees = employees.map(toPublicEmployee);
  const { name, timezone, currency, officeStart, officeEnd } = admin.settings;
  const { pointValue, latesPerDeduction, salaryDayDivisor, graceMinutes } = admin.settings;

  const leaderboard = Object.fromEntries(
    metrics.map((metric) => [
      metric,
      Object.fromEntries(
        periods.map((period) => [
          period,
          rankEmployees(employees, work, metric, period).map((row) => ({
            ...row,
            employee: toPublicEmployee(row.employee),
          })),
        ]),
      ),
    ]),
  ) as MyData["leaderboard"];

  const payroll = recentMonths(input.today, SALARY_HISTORY_MONTHS).flatMap((month) => {
    const row = payrollRows(employees, work, admin, month).find(
      (item) => item.employeeId === employeeId,
    );
    return row ? [{ ...row, month }] : [];
  });

  const complaints = admin.complaints
    .flatMap(
      (complaint) =>
        complaintForViewer(complaint, employeeId, publicEmployees, input.anonymousLabel) ?? [],
    )
    .sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));

  const earlyRule = work.rules.find((rule) => rule.condition === "hours_early" && rule.enabled);

  return {
    employee,
    roleName: input.roles.find((role) => role.id === employee.roleId)?.name ?? "",
    departments: input.departments,
    settings: {
      name,
      timezone,
      currency,
      officeStart,
      officeEnd,
      pointValue,
      latesPerDeduction,
      salaryDayDivisor,
      graceMinutes,
    },
    tasks: ownRows(work.tasks, employeeId),
    attendance: ownRows(work.attendance, employeeId),
    points: ownRows(work.points, employeeId),
    payroll,
    increments: ownRows(admin.increments, employeeId),
    reports: ownRows(admin.reports, employeeId),
    complaints,
    complaintDraft: input.complaintDraft,
    colleagues: publicEmployees.filter((item) => item.id !== employeeId),
    leaderboard,
    earlyTaskRule: earlyRule ? { hours: earlyRule.threshold, points: earlyRule.points } : null,
    security: input.security,
  };
}

// ───────────────────────── Tasks ─────────────────────────

export const isOpenTask = (task: WorkTask) => task.status !== "done";

export function taskGroups(tasks: WorkTask[], month: MonthString) {
  return {
    open: tasks.filter(isOpenTask),
    done: tasks.filter((task) => task.status === "done" && (task.completed ?? task.due).startsWith(month)),
    all: tasks,
  };
}

/** Minutes from now until the deadline; end of day when the task has no time. */
export function minutesUntilDue(task: WorkTask, today: DateString, now: TimeString): number {
  const dueMinutes = toMinutes(task.dueTime ?? "23:59");
  return daysBetween(today, task.due) * MINUTES_PER_DAY + dueMinutes - toMinutes(now);
}

export type DueState =
  | { kind: "done"; early: boolean }
  /** At least 1: a task counts as one day overdue until two full days have passed. */
  | { kind: "overdue"; days: number }
  | { kind: "left"; minutes: number; days: number };

export function dueState(task: WorkTask, today: DateString, now: TimeString): DueState {
  if (task.status === "done") {
    return { kind: "done", early: Boolean(task.completed && task.completed < task.due) };
  }
  const minutes = minutesUntilDue(task, today, now);
  if (minutes < 0) {
    return { kind: "overdue", days: Math.max(1, Math.floor(-minutes / MINUTES_PER_DAY)) };
  }
  return { kind: "left", minutes, days: daysBetween(today, task.due) };
}

/** Soonest deadline first; overdue tasks after the upcoming ones. */
export function sortOpenTasks(tasks: WorkTask[], today: DateString): WorkTask[] {
  const upcoming = tasks.filter((task) => isOpenTask(task) && task.due >= today);
  const overdue = tasks.filter((task) => isOpenTask(task) && task.due < today);
  const byDue = (a: WorkTask, b: WorkTask) => a.due.localeCompare(b.due);
  return [...upcoming.sort(byDue), ...overdue.sort(byDue)];
}

/** Dashboard list: the next open tasks, then the most recently finished one. */
export function dashboardTasks(tasks: WorkTask[], today: DateString, openLimit = 4): WorkTask[] {
  const open = sortOpenTasks(tasks, today).slice(0, openLimit);
  const lastDone = tasks
    .filter((task) => task.status === "done")
    .sort((a, b) => (b.completed ?? b.due).localeCompare(a.completed ?? a.due))[0];
  return lastDone ? [...open, lastDone] : open;
}

export function tasksDueSummary(tasks: WorkTask[], today: DateString) {
  const open = tasks.filter(isOpenTask);
  return {
    thisWeek: open.filter((task) => periodContains(task.due, "weekly")).length,
    today: open.filter((task) => task.due === today).length,
  };
}

// ─────────────────────── Attendance ───────────────────────

/** Overtime counts from one full hour after office end, as the overtime rule does. */
export function countedOvertime(record: AttendanceRecord, employee: Employee): number {
  if (!record.checkOut) return 0;
  const minutes = toMinutes(record.checkOut) - toMinutes(employee.officeEnd);
  return minutes >= 60 ? minutes : 0;
}

export function workedMinutes(record: AttendanceRecord, today: DateString, now: TimeString): number {
  if (!record.checkIn) return 0;
  const end = record.checkOut ?? (record.date === today ? now : undefined);
  return end ? Math.max(0, toMinutes(end) - toMinutes(record.checkIn)) : 0;
}

export type DayKind = "present" | "late" | "absent" | "leave" | "off" | "none";

/** `none` = nothing to show yet (a future day, or today before the first punch). */
export function dayKind(
  record: AttendanceRecord | undefined,
  date: DateString,
  employee: Employee,
  policy: SalaryPolicy,
  today: DateString,
): DayKind {
  if (!record) return employee.weeklyOff.includes(weekdayOf(date)) ? "off" : "none";
  if (record.status === "weekly_off") return "off";
  if (record.status === "leave") return "leave";
  if (!record.checkIn) return date === today ? "none" : "absent";
  return isLate(record.checkIn, employee.officeStart, policy.graceMinutes) ? "late" : "present";
}

/**
 * The "next late = salary cut" warning.
 * With 2 lates per cut: 3 lates → 1 day already cut, 1 of 2 toward the next, 1 late away.
 */
export function lateWarning(lateDays: number, policy: SalaryPolicy) {
  const toward = latesTowardNextCut(lateDays, policy);
  const latesAway = policy.latesPerDeduction - toward;
  return {
    lateDays,
    toward,
    perCut: policy.latesPerDeduction,
    daysCut: lateDeductionDays(lateDays, policy),
    latesAway,
    /** True when one more late check-in costs a day's salary. */
    nextLateCuts: latesAway === 1,
  };
}

/** What a late day cost: nothing yet, or the day that completed a salary cut. */
export function lateNote(lateNumber: number, policy: SalaryPolicy): "first" | "cut" | "counted" {
  if (lateNumber % policy.latesPerDeduction === 0) return "cut";
  return lateNumber === 1 ? "first" : "counted";
}

export function attendanceSummary(
  records: AttendanceRecord[],
  employee: Employee,
  policy: SalaryPolicy,
  month: MonthString,
  today: DateString,
) {
  const inMonth = records.filter((record) => record.date.startsWith(month) && record.date <= today);
  const working = inMonth.filter((record) => record.status !== "weekly_off");
  const present = working.filter((record) => record.checkIn);
  const lates = lateRecords(records, employee, month, policy);
  const overtime = inMonth.map((record) => countedOvertime(record, employee)).filter(Boolean);
  const checkInTotal = present.reduce((sum, record) => sum + toMinutes(record.checkIn!), 0);
  const averageMinutes = present.length ? Math.round(checkInTotal / present.length) : null;

  return {
    workingDays: working.length,
    presentDays: present.length,
    leaveDays: working.filter((record) => record.status === "leave").length,
    lateDates: lates.map((record) => record.date),
    averageCheckIn: averageMinutes === null ? null : minutesToTime(averageMinutes),
    overtimeMinutes: overtime.reduce((sum, minutes) => sum + minutes, 0),
    overtimeDays: overtime.length,
  };
}

export interface CalendarDay {
  date: DateString;
  day: number;
  kind: DayKind;
  overtime: boolean;
  isToday: boolean;
  isFuture: boolean;
}

/** Month grid, Sunday first. `null` pads the first and last week. */
export function calendarWeeks(
  month: MonthString,
  records: AttendanceRecord[],
  employee: Employee,
  policy: SalaryPolicy,
  today: DateString,
): (CalendarDay | null)[][] {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const cells: (CalendarDay | null)[] = Array.from(
    { length: new Date(year, monthNumber - 1, 1).getDay() },
    () => null,
  );

  for (let day = 1; day <= daysInMonth; day++) {
    const date = toDateString(new Date(year, monthNumber - 1, day));
    const record = records.find((item) => item.date === date);
    cells.push({
      date,
      day,
      kind: dayKind(record, date, employee, policy, today),
      overtime: record ? countedOvertime(record, employee) > 0 : false,
      isToday: date === today,
      isFuture: date > today,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (CalendarDay | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function todayStatus(
  record: AttendanceRecord | undefined,
  employee: Employee,
  policy: SalaryPolicy,
  today: DateString,
  now: TimeString,
) {
  const officeMinutes = toMinutes(employee.officeEnd) - toMinutes(employee.officeStart);
  const worked = record ? workedMinutes(record, today, now) : 0;
  return {
    kind: dayKind(record, today, employee, policy, today),
    checkIn: record?.checkIn,
    checkOut: record?.checkOut,
    workedMinutes: worked,
    officeMinutes,
    /** Positive = minutes before office start, negative = minutes after. */
    earlyMinutes: record?.checkIn ? -minutesAfterStart(record.checkIn, employee.officeStart) : null,
    progress: officeMinutes > 0 ? Math.min(100, (worked / officeMinutes) * 100) : 0,
  };
}

// ───────────────────────── Points ─────────────────────────

export function monthPoints(points: PointEntry[], month: MonthString) {
  const entries = points
    .filter((entry) => entry.date.startsWith(month))
    // Stable sort: entries of the same day keep the store's newest-first order.
    .sort((a, b) => b.date.localeCompare(a.date));
  return {
    entries,
    totals: sumPoints(entries),
    earnedTimes: entries.filter((entry) => entry.points > 0).length,
    deductedTimes: entries.filter((entry) => entry.points < 0).length,
  };
}

/** Earned and deducted totals per month for the bar chart, oldest first. */
export function pointsChart(points: PointEntry[], months: MonthString[]) {
  return months.map((month) => {
    const totals = sumPoints(points.filter((entry) => entry.date.startsWith(month)));
    return { month, earned: totals.earned, deducted: totals.deducted };
  });
}

/** Where a person would rank with a different total, using the board's own ordering. */
export function rankWithValue(rows: RankedEmployee[], employeeId: string, value: number): number {
  const changed = rows.map((row) => (row.employee.id === employeeId ? { ...row, value } : row));
  changed.sort(
    (a, b) => b.value - a.value || a.employee.fullName.localeCompare(b.employee.fullName),
  );
  return changed.findIndex((row) => row.employee.id === employeeId) + 1;
}

/** The tip under the chart: what the month looks like without late check-ins. */
export function latePointsTip(entries: PointEntry[], rows: RankedEmployee[], employeeId: string) {
  const deductions = entries.filter((entry) => entry.points < 0);
  const late = deductions.filter(
    (entry) => entry.source.kind === "rule" && entry.source.ruleName === "Late check-in",
  );
  const lost = late.reduce((sum, entry) => sum - entry.points, 0);
  const netWithout = sumPoints(entries).net + lost;
  const currentRank = rows.find((row) => row.employee.id === employeeId)?.rank ?? 0;
  return {
    lateCount: late.length,
    deductionCount: deductions.length,
    netWithout,
    currentRank,
    rankWithout: rankWithValue(rows, employeeId, netWithout),
  };
}

// ─────────────────────── Daily report ───────────────────────

export const REPORT_MAX_BYTES = 10 * 1024 * 1024;

export type ReportFileError = "type" | "size" | "empty";

/** PDF only, up to 10 MB. Browsers may leave `type` empty for dropped files. */
export function validateReportFile(file: {
  name: string;
  size: number;
  type: string;
}): ReportFileError | null {
  const isPdfName = file.name.toLowerCase().endsWith(".pdf");
  const isPdfType = file.type === "application/pdf" || file.type === "";
  if (!isPdfName || !isPdfType) return "type";
  if (file.size <= 0) return "empty";
  if (file.size > REPORT_MAX_BYTES) return "size";
  return null;
}

/** "Rahim Uddin", "2026-11-10" → "rahim-uddin-2026-11-10.pdf" (the admin screen's name). */
export function reportFileName(fullName: string, date: DateString): string {
  return `${fullName.trim().toLowerCase().replace(/\s+/g, "-")}-${date}.pdf`;
}

export function bytesToMb(bytes: number): number {
  return Math.max(0.1, Math.round((bytes / (1024 * 1024)) * 10) / 10);
}

export type MyReportStatus = "submitted" | "late" | "missing" | "leave";

export interface MyReportRow {
  date: DateString;
  status: MyReportStatus;
  report?: DailyReport;
}

/** Past days of the month, newest first. Leave days need no report. */
export function pastReportRows(
  reports: DailyReport[],
  attendance: AttendanceRecord[],
  month: MonthString,
  today: DateString,
): MyReportRow[] {
  const leaveDates = attendance
    .filter((record) => record.status === "leave")
    .map((record) => record.date);
  const dates = new Set([...reports.map((report) => report.date), ...leaveDates]);

  return [...dates]
    .filter((date) => date.startsWith(month) && date < today)
    .sort((a, b) => b.localeCompare(a))
    .map((date) => {
      const report = reports.find((item) => item.date === date);
      if (leaveDates.includes(date)) return { date, status: "leave" as const };
      return { date, status: report ? reportStatus(report) : ("missing" as const), report };
    });
}

export function reportTotals(rows: MyReportRow[]) {
  const required = rows.filter((row) => row.status !== "leave");
  return {
    required: required.length,
    submitted: required.filter((row) => row.status !== "missing").length,
  };
}

// ─────────────────────── Complaints ───────────────────────

/** "@sab" or "sab" → colleagues whose name matches, minus those already tagged. */
export function searchColleagues(
  query: string,
  colleagues: PublicEmployee[],
  taggedIds: string[],
  limit = 5,
): PublicEmployee[] {
  const text = query.trim().replace(/^@/, "").toLowerCase();
  if (!text) return [];
  return colleagues
    .filter((person) => !taggedIds.includes(person.id))
    .filter((person) =>
      person.fullName
        .toLowerCase()
        .split(/\s+/)
        .some((word) => word.startsWith(text)),
    )
    .slice(0, limit);
}

/** Trims the text and keeps only real colleagues as tags, each once, never the author. */
export function cleanComplaint(
  input: ComplaintInput,
  authorId: string,
  knownIds: string[],
): ComplaintInput {
  const taggedIds = [...new Set(input.taggedIds)].filter(
    (id) => id !== authorId && knownIds.includes(id),
  );
  return {
    subject: input.subject.trim(),
    category: input.category,
    body: input.body.trim(),
    taggedIds,
    hideName: input.hideName,
  };
}
