import { liveInstant, nowInstant, todayDate } from "@/lib/clock";
import { formatDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { queueAutomaticEvent } from "@/lib/logic/kpi";
import {
  autoFillLists,
  cleanItems,
  dailyPdfFileName,
  dailySnapshotHash,
  isEmptyReport,
} from "@/lib/logic/reports";
import { buildTimeSnapshot, dhakaDate, dhakaInstant } from "@/lib/logic/time";
import { overtimeMinutes } from "@/lib/logic/work";
import { reportItemCounts } from "@/lib/logic/productivity";
import { toMinutes } from "@/lib/payroll";
import { dailyDraftSchema, reportQuerySchema } from "@/lib/schemas/reports";
import type { DailyDraftInput, DailyReportV2, EmployeeReport, Page, ReportQuery } from "../phase8-types";
import { ApiError } from "../types";
import { workWithHistory } from "./admin-c-store";
import { PDF_GENERATOR } from "./data/phase8-reports";
import { addNotice, PHASE8_KEY, type Phase8Data, readPhase8, writePhase8 } from "./phase8-store";
import { readPeople } from "./store";
import { commitMockRecords } from "./transaction";
import { readWork } from "./work-store";

const REPORT_PAGE_SIZE = 50;
const WORK_KEY = "ia.mock.work.v1";
const invalid = (message = t("work.invalid")) => new ApiError(message, 422, "validation");
const missing = () => new ApiError(t("phase8.reports.notFound"), 404, "not_found");
const conflict = (message: string) => new ApiError(message, 409, "conflict");

export const dailyReportId = (employeeId: string, date: string) => `${date}-${employeeId}`;

function ownerOf(employeeId: string) {
  const people = readPeople();
  const employee = people.employees.find((item) => item.id === employeeId);
  if (!employee) throw invalid();
  return { employee, roleName: people.roles.find((role) => role.id === employee.roleId)?.name ?? "" };
}

/** Meetings, breaks and working time of one day, as they stand right now. */
function timeSnapshot(data: Phase8Data, employeeId: string, date: string) {
  const work = workWithHistory();
  const approvedOvertime = work.overtime
    .filter((entry) => entry.employeeId === employeeId && entry.date === date && entry.status === "approved")
    .reduce((sum, entry) => sum + overtimeMinutes(entry), 0);
  return buildTimeSnapshot({
    date,
    record: work.attendance.find(
      (item) => item.employeeId === employeeId && item.date === date && item.status !== "leave",
    ),
    meetings: data.meetings.filter((item) => item.employeeId === employeeId),
    breaks: data.breaks.filter((item) => item.employeeId === employeeId),
    approvedOvertimeMinutes: approvedOvertime,
    approvedOvertimeWindows: work.overtime
      .filter((o) => o.employeeId === employeeId && o.date === date && o.status === "approved")
      .map((o) => [Date.parse(dhakaInstant(date, o.officeEnd)), Date.parse(dhakaInstant(date, o.checkOut))]),
    now: liveInstant(),
  });
}

function checkDate(date: string, joiningDate?: string) {
  if (date > todayDate()) throw invalid(t("phase8.reports.error.future"));
  if (joiningDate && date < joiningDate) throw invalid(t("phase8.reports.error.beforeJoining"));
}

/**
 * The report for one day: the saved draft or the submitted report, or a new
 * draft filled in from the day's tasks. A draft always shows the day's current
 * meetings and breaks; a submitted report keeps what it captured.
 */
export function dailyDraft(employeeId: string, date: string): DailyReportV2 {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid();
  const { employee, roleName } = ownerOf(employeeId);
  checkDate(date, employee.joiningDate);
  const data = readPhase8();
  const saved = data.dailyReports.find((report) => report.employeeId === employeeId && report.date === date);
  if (saved?.status === "submitted") return structuredClone(saved);

  const time = timeSnapshot(data, employeeId, date);
  if (saved) return structuredClone({ ...saved, time });
  const tasks = readWork().tasks.filter((task) => task.employeeId === employeeId);
  return {
    id: dailyReportId(employeeId, date),
    kind: "daily",
    employeeId,
    date,
    nameSnapshot: employee.fullName,
    usernameSnapshot: employee.username,
    roleSnapshot: roleName,
    ...autoFillLists(tasks, date),
    dayNote: "",
    time,
    status: "draft",
    sourceVersion: "auto",
  };
}

export function saveDailyDraft(employeeId: string, input: DailyDraftInput): DailyReportV2 {
  const parsed = dailyDraftSchema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message);
  const value = parsed.data;
  const { employee, roleName } = ownerOf(employeeId);
  checkDate(value.date, employee.joiningDate);

  const data = readPhase8();
  const existing = data.dailyReports.find(
    (report) => report.employeeId === employeeId && report.date === value.date,
  );
  if (existing?.status === "submitted") throw conflict(t("phase8.reports.error.locked"));

  const draft: DailyReportV2 = {
    id: dailyReportId(employeeId, value.date),
    kind: "daily",
    employeeId,
    date: value.date,
    nameSnapshot: employee.fullName,
    usernameSnapshot: employee.username,
    roleSnapshot: roleName,
    done: cleanItems(value.done),
    upcoming: cleanItems(value.upcoming),
    dayNote: value.dayNote,
    time: timeSnapshot(data, employeeId, value.date),
    status: "draft",
    sourceVersion: nowInstant(),
  };
  data.dailyReports = existing
    ? data.dailyReports.map((report) => (report.id === draft.id ? draft : report))
    : [...data.dailyReports, draft];
  writePhase8(data);
  return structuredClone(draft);
}

/** Locks a saved draft. Submitting again returns the same locked report. */
export function submitDaily(employeeId: string, id: string): DailyReportV2 {
  const data = readPhase8();
  // Another person's report ID answers exactly like one that does not exist.
  const report = data.dailyReports.find((item) => item.id === id && item.employeeId === employeeId);
  if (!report) throw missing();
  if (report.status === "submitted") return structuredClone(report);
  if (isEmptyReport(report)) throw invalid(t("phase8.reports.error.empty"));

  const running = data.breaks.some(
    (entry) => entry.employeeId === employeeId && !entry.endedAt && dhakaDate(entry.startedAt) <= report.date,
  );
  if (running) throw conflict(t("phase8.reports.error.activeBreak"));

  const { employee } = ownerOf(employeeId);
  // The snapshot is taken once, here; later edits to meetings or breaks never change it.
  report.time = timeSnapshot(data, employeeId, report.date);
  report.status = "submitted";
  report.productivitySnapshot = {
    scheduledSeconds:
      employee.workingHours !== undefined
        ? employee.workingHours * 3600
        : Math.max(0, toMinutes(employee.officeEnd) - toMinutes(employee.officeStart)) * 60,
    ...reportItemCounts(report, readWork().tasks),
  };
  report.submittedAt = nowInstant();
  report.sourceVersion = report.submittedAt;
  report.pdf = {
    fileName: dailyPdfFileName(report.usernameSnapshot, report.date),
    contentHash: dailySnapshotHash(report),
    generatorVersion: PDF_GENERATOR,
  };
  addNotice(data, {
    id: `report-submitted:${report.id}`,
    to: "admin",
    title: t("phase8.reports.notice.submitted", { name: employee.fullName }),
    body: formatDate(report.date),
  });

  // An on-time report proposes its KPI point; it still waits in the KPI Approve list.
  const work = readWork();
  if (dhakaDate(report.submittedAt) === report.date) {
    queueAutomaticEvent(
      work,
      {
        id: `report-submitted:${report.id}`,
        employeeId,
        date: report.date,
        event: "report_submitted",
        condition: "report_on_time",
        value: 1,
      },
      readPeople().employees,
    );
  }
  // The report and its KPI proposal are saved together or not at all.
  commitMockRecords({ [PHASE8_KEY]: data, [WORK_KEY]: work });
  return structuredClone(report);
}

interface ListScope {
  /** Restricts the list to one owner (employee callers). */
  ownerId?: string;
  /** Admin lists show submitted reports only; drafts stay private. */
  submittedOnly: boolean;
}

export function listReports(query: ReportQuery = {}, scope: ListScope): Page<EmployeeReport> {
  const parsed = reportQuerySchema.safeParse(query);
  if (!parsed.success) throw invalid();
  const value = parsed.data;
  const people = readPeople().employees;
  const departmentOf = (employeeId: string) => people.find((item) => item.id === employeeId)?.departmentId;
  const employeeId = scope.ownerId ?? value.employeeId;

  const data = readPhase8();
  const all: EmployeeReport[] = [...data.dailyReports, ...data.periodReports];
  const matching = all
    .filter((report) => !value.kind || report.kind === value.kind)
    .filter((report) => !employeeId || report.employeeId === employeeId)
    .filter((report) => !scope.submittedOnly || report.status === "submitted")
    .filter((report) => !value.departmentId || departmentOf(report.employeeId) === value.departmentId)
    .filter((report) => {
      const date = report.kind === "daily" ? report.date : report.from;
      return (!value.from || date >= value.from) && (!value.to || date <= value.to);
    })
    .sort((a, b) => {
      const left = a.kind === "daily" ? a.date : a.from;
      const right = b.kind === "daily" ? b.date : b.from;
      return right.localeCompare(left) || a.employeeId.localeCompare(b.employeeId);
    });

  const pages = Math.max(1, Math.ceil(matching.length / REPORT_PAGE_SIZE));
  const page = Math.min(value.page ?? 1, pages);
  return structuredClone({
    items: matching.slice((page - 1) * REPORT_PAGE_SIZE, page * REPORT_PAGE_SIZE),
    total: matching.length,
    page,
    pageSize: REPORT_PAGE_SIZE,
  });
}

/** One report for its owner or the admin. Anyone else's ID is a 404; admins never see drafts. */
export function getReport(id: string, viewer: { employeeId?: string; admin: boolean }): EmployeeReport {
  const data = readPhase8();
  const all: EmployeeReport[] = [...data.dailyReports, ...data.periodReports];
  const report = all.find((item) => item.id === id);
  const allowed =
    report && (viewer.admin ? report.status === "submitted" : report.employeeId === viewer.employeeId);
  if (!allowed) throw missing();
  return structuredClone(report);
}
