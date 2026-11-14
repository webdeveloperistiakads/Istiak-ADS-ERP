import type { DailyReportV2, ISOInstant, ReportItem } from "@/lib/api/phase8-types";
import type { WorkTask } from "@/lib/api/work-types";
import type { AttendanceRecord, DateString, Employee } from "@/types";
import { expandDates, isScheduledDay } from "./leave";
import { dhakaDate } from "./time";

export const MAX_REPORT_ITEMS = 50;
export const MAX_ITEM_LENGTH = 500;
export const MAX_NOTE_LENGTH = 1000;

function taskText(task: WorkTask): string {
  return task.client ? `${task.title} — ${task.client}` : task.title;
}

/**
 * The lists a new daily report starts with: Done = the employee's tasks
 * completed on that day, Upcoming = their tasks still open, soonest first.
 * The employee can edit, add and remove items afterwards.
 */
export function autoFillLists(
  tasks: WorkTask[],
  date: DateString,
): { done: ReportItem[]; upcoming: ReportItem[] } {
  const done = tasks
    .filter((task) => task.status === "done" && task.completed === date)
    .map((task) => ({ id: `task:${task.id}`, text: taskText(task), taskId: task.id }));
  const upcoming = tasks
    .filter((task) => task.status !== "done")
    .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
    .map((task) => ({ id: `task:${task.id}`, text: taskText(task), taskId: task.id, dueDate: task.due }));
  return { done: done.slice(0, MAX_REPORT_ITEMS), upcoming: upcoming.slice(0, MAX_REPORT_ITEMS) };
}

/** Trims every item, drops empty ones and keeps IDs stable and unique. */
export function cleanItems(items: ReportItem[]): ReportItem[] {
  const seen = new Set<string>();
  const result: ReportItem[] = [];
  for (const item of items) {
    const text = item.text.trim();
    if (!text) continue;
    let id = item.id || `item:${result.length + 1}`;
    while (seen.has(id)) id = `${id}'`;
    seen.add(id);
    result.push({ ...item, id, text });
  }
  return result;
}

/** A report with no list items and no note says nothing and cannot be submitted. */
export function isEmptyReport(report: Pick<DailyReportV2, "done" | "upcoming" | "dayNote">): boolean {
  return !report.done.length && !report.upcoming.length && !report.dayNote.trim();
}

export type DailyReportStatus = "submitted" | "late" | "missing";

/** Late = submitted on a later Dhaka date than the day it reports on. */
export function dailyStatus(
  report: Pick<DailyReportV2, "date" | "status" | "submittedAt"> | undefined,
): DailyReportStatus {
  if (!report || report.status !== "submitted" || !report.submittedAt) return "missing";
  return dhakaDate(report.submittedAt) > report.date ? "late" : "submitted";
}

/**
 * Days a report is expected for: scheduled workdays up to today with an
 * attendance record that is not Paid Leave or Off. Today only counts once its
 * report is in, so an unfinished day is never "Missing".
 */
export function expectedReportDates(
  employee: Pick<Employee, "id" | "weeklyOff" | "joiningDate">,
  attendance: AttendanceRecord[],
  reports: Pick<DailyReportV2, "employeeId" | "date" | "status">[],
  range: { from: DateString; to: DateString },
  today: DateString,
): DateString[] {
  const submitted = (date: DateString) =>
    reports.some(
      (report) => report.employeeId === employee.id && report.date === date && report.status === "submitted",
    );
  return expandDates(range.from, range.to).filter((date) => {
    if (date > today || !isScheduledDay(employee, date)) return false;
    if (submitted(date)) return true;
    if (date === today) return false;
    const record = attendance.find((item) => item.employeeId === employee.id && item.date === date);
    return Boolean(record) && record!.status !== "leave" && record!.status !== "weekly_off";
  });
}

export interface ReportHistoryRow {
  date: DateString;
  status: DailyReportStatus;
  report?: DailyReportV2;
}

/** One row per expected day, newest first: Submitted, Late or Missing. */
export function reportHistory(
  employee: Pick<Employee, "id" | "weeklyOff" | "joiningDate">,
  attendance: AttendanceRecord[],
  reports: DailyReportV2[],
  range: { from: DateString; to: DateString },
  today: DateString,
): ReportHistoryRow[] {
  return expectedReportDates(employee, attendance, reports, range, today)
    .sort((a, b) => b.localeCompare(a))
    .map((date) => {
      const report = reports.find(
        (item) => item.employeeId === employee.id && item.date === date && item.status === "submitted",
      );
      return { date, status: dailyStatus(report), report };
    });
}

export function historyCounts(rows: ReportHistoryRow[]) {
  return {
    submitted: rows.filter((row) => row.status !== "missing").length,
    late: rows.filter((row) => row.status === "late").length,
    missing: rows.filter((row) => row.status === "missing").length,
  };
}

/** Short stable fingerprint of text (FNV-1a), used to tell snapshots apart. */
export function contentHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** "IstiakAds_DailyReport_rahim.uddin_2026-11-10.pdf". */
export function dailyPdfFileName(username: string, date: DateString): string {
  return `IstiakAds_DailyReport_${username}_${date}.pdf`;
}

/** The parts of a report that make up its locked content. */
export function dailySnapshotHash(report: DailyReportV2): string {
  return contentHash(
    JSON.stringify([
      report.employeeId,
      report.date,
      report.done,
      report.upcoming,
      report.dayNote,
      report.time,
      report.productivitySnapshot,
    ]),
  );
}

/** True when an instant is a full UTC ISO timestamp. */
export function isInstant(value: string | undefined): value is ISOInstant {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value));
}
