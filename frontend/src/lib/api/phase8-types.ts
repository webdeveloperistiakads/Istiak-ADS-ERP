import type { AttendanceRecord, ComplaintResolution, ComplaintValidity, Employee, TaskStatus } from "@/types";
import type { Complaint } from "./admin-c-types";
import type { PublicEmployee, WorkTask } from "./work-types";

export interface TaskInput {
  title: string;
  client?: string;
  note?: string;
  priority: "low" | "medium" | "high";
  bucket: "today" | "upcoming";
  due?: string;
}

export interface TasksApi {
  mine(): Promise<WorkTask[]>;
  create(input: TaskInput): Promise<WorkTask>;
  reschedule(id: string, due: string): Promise<WorkTask>;
  setStatus(id: string, status: TaskStatus): Promise<WorkTask>;
  start(id: string): Promise<WorkTask>;
  decline(id: string, input: { reason: string; faceToFaceConfirmed: boolean }): Promise<WorkTask>;
}

export type Decision = "pending" | "approved" | "rejected";
export interface KpiCandidate {
  id: string;
  employeeId: string;
  eventId: string;
  ruleId: string;
  ruleVersion: string;
  ruleName: string;
  eventDate: string;
  proposedPoints: number;
  reason: string;
  status: Decision;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionReason?: string;
  appliedEntryId?: string;
}

export interface KpiQuery {
  status?: Decision;
  employeeId?: string;
  month?: string;
}
export interface KpiApi {
  candidates(query?: KpiQuery): Promise<KpiCandidate[]>;
  mine(query?: { month?: string }): Promise<KpiCandidate[]>;
  decide(id: string, input: { status: "approved" | "rejected"; reason?: string }): Promise<KpiCandidate>;
}

/** UTC ISO timestamp, e.g. "2026-11-10T05:30:00.000Z". */
export type ISOInstant = string;

export interface DecisionAudit {
  decidedBy?: string;
  decidedAt?: ISOInstant;
  decisionReason?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ───────────────────────── C-1 Paid leave ─────────────────────────

export interface LeaveRequest extends DecisionAudit {
  id: string;
  employeeId: string;
  /** Inclusive whole days, `YYYY-MM-DD`. */
  from: string;
  to: string;
  reason: string;
  type: "paid";
  status: Decision;
  requestedAt: ISOInstant;
}

export interface LeaveInput {
  from: string;
  to: string;
  reason: string;
}

export interface LeaveQuery {
  month?: string;
  employeeId?: string;
  status?: Decision;
}

export interface LeaveApi {
  mine(): Promise<LeaveRequest[]>;
  apply(input: LeaveInput): Promise<LeaveRequest>;
  list(query?: LeaveQuery): Promise<LeaveRequest[]>;
  decide(id: string, input: { status: "approved" | "rejected"; reason?: string }): Promise<LeaveRequest>;
}

// ───────────────────────── C-2 Calendars ─────────────────────────

export interface AttendanceMonth {
  month: string;
  records: AttendanceRecord[];
  /** Approved leave touching the month. Pending and rejected never appear. */
  leave: LeaveRequest[];
  /** The employee's joining date, when known. */
  availableFrom?: string;
}

/** A roster row: public identity plus the schedule needed to draw Off and pre-joining days. */
export type CalendarEmployee = PublicEmployee & Pick<Employee, "weeklyOff" | "joiningDate" | "officeStart">;

export interface AdminAttendanceMonth extends AttendanceMonth {
  employees: CalendarEmployee[];
}

export interface CalendarQuery {
  departmentId?: string;
  search?: string;
  page?: number;
}

export interface CalendarApi {
  mine(month: string): Promise<AttendanceMonth>;
  list(month: string, query?: CalendarQuery): Promise<Page<AdminAttendanceMonth>>;
}

export interface DateRange {
  from: string;
  to: string;
}

// ───────────────────────── C-12 Meeting Zone ─────────────────────────

export interface MeetingEntry {
  id: string;
  employeeId: string;
  /** Dhaka calendar date of the meeting. */
  date: string;
  title: string;
  startAt: ISOInstant;
  endAt: ISOInstant;
  note?: string;
  createdAt: ISOInstant;
  updatedAt: ISOInstant;
}

export interface MeetingInput {
  /** Set to edit one of the caller's own meetings. */
  id?: string;
  date: string;
  title: string;
  /** `HH:mm`, Asia/Dhaka. */
  startTime: string;
  endTime: string;
  note?: string;
}

export interface MeetingsApi {
  mine(range: DateRange): Promise<MeetingEntry[]>;
  save(input: MeetingInput): Promise<MeetingEntry>;
  /** Admin, view only. */
  list(query: DateRange & { employeeId: string }): Promise<MeetingEntry[]>;
}

// ───────────────────────── C-13 Lunch Zone ─────────────────────────

export interface BreakEntry {
  id: string;
  employeeId: string;
  startedAt: ISOInstant;
  endedAt?: ISOInstant;
  /** Username of the admin who ended it; unset when the employee stopped it. */
  endedBy?: string;
  endReason?: string;
  /** When the one-hour reminder was sent. */
  remindedAt?: ISOInstant;
  version: number;
}

export interface BreaksApi {
  mine(range: DateRange): Promise<BreakEntry[]>;
  /** The caller's running break, or null. */
  active(): Promise<BreakEntry | null>;
  start(): Promise<BreakEntry>;
  stop(id: string): Promise<BreakEntry>;
  /** Admin: everyone on a break right now. */
  listActive(): Promise<BreakEntry[]>;
  /** Admin: everyone's breaks in a date range, view only. */
  list(range: DateRange): Promise<BreakEntry[]>;
  /** Admin: end a running break now, with a reason. */
  end(id: string, input: { reason: string }): Promise<BreakEntry>;
}

export interface TimeTotals {
  grossSeconds: number;
  breakSeconds: number;
  /** Gross time minus break time. Meetings are inside it, counted once. */
  workingSeconds: number;
  meetingSeconds: number;
  approvedOvertimeSeconds: number;
}

// ───────────────────────── C-3 Daily report ─────────────────────────

export interface ReportItem {
  id: string;
  text: string;
  taskId?: string;
  dueDate?: string;
}

export interface ReportTimeSnapshot extends TimeTotals {
  meetings: MeetingEntry[];
  breaks: BreakEntry[];
}

export interface PdfMetadata {
  fileName: string;
  contentHash: string;
  generatorVersion: string;
}

export interface DailyReportV2 {
  id: string;
  kind: "daily";
  employeeId: string;
  date: string;
  nameSnapshot: string;
  /** Used in the PDF file name. */
  usernameSnapshot: string;
  roleSnapshot: string;
  done: ReportItem[];
  upcoming: ReportItem[];
  dayNote: string;
  time: ReportTimeSnapshot;
  status: "draft" | "submitted";
  submittedAt?: ISOInstant;
  sourceVersion: string;
  productivitySnapshot?: { scheduledSeconds: number; doneCount: number; upcomingCount: number };
  pdf?: PdfMetadata;
}

// ───────────────────────── C-6 / C-7 Complaints ─────────────────────────

/** An account that can be @-tagged. Never carries salary, schedule or contact details. */
export interface MentionAccount {
  /** Employee ID, or the username for an admin. */
  id: string;
  username: string;
  displayName: string;
  role: "admin" | "employee";
  active: boolean;
}

export interface PublicComplaintMessage {
  id: string;
  /** "Anonymous" (or "You (hidden)") when the complaint's author hid their name. */
  authorLabel: string;
  body: string;
  time: string;
  /** True when the complaint's author wrote it. */
  fromAuthor: boolean;
}

/** A complaint as every employee may see it: no author ID, no internal notes. */
export interface PublicComplaint {
  id: string;
  title: string;
  category: string;
  body: string;
  raisedAt: string;
  resolution: ComplaintResolution;
  validity: ComplaintValidity;
  mine: boolean;
  authorLabel: string;
  tagged: { id: string; username: string }[];
  messages: PublicComplaintMessage[];
}

export interface ComplaintQuery {
  filter?: "all" | "mine" | "tagged";
  search?: string;
  page?: number;
}

export interface ComplaintsApi {
  /** Employee: every company complaint, sanitized. */
  listPublic(query?: ComplaintQuery): Promise<Page<PublicComplaint>>;
  getPublic(id: string): Promise<PublicComplaint>;
  /** Any signed-in user: the accounts that can be @-tagged. */
  mentionAccounts(): Promise<MentionAccount[]>;
  /** Admin only. */
  setStatus(
    id: string,
    input: { resolution: ComplaintResolution; validity: ComplaintValidity },
  ): Promise<Complaint>;
}

export interface DailyDraftInput {
  date: string;
  done: ReportItem[];
  upcoming: ReportItem[];
  dayNote: string;
}

// ───────────────────────── C-4 Weekly and monthly reports ─────────────────────────

/** One editable part of a period report: a heading and its lines. */
export interface PeriodSection {
  id: "totals" | "done" | "upcoming" | "meetings" | "time" | "highlights" | "risks";
  heading: string;
  lines: string[];
}

export interface PeriodReport {
  id: string;
  employeeId: string;
  kind: "weekly" | "monthly";
  /** First and last day of the closed week (Mon–Sun) or month. */
  from: string;
  to: string;
  nameSnapshot: string;
  usernameSnapshot: string;
  roleSnapshot: string;
  sourceReportIds: string[];
  /** Changes when the daily reports behind the summary change. */
  sourceVersion: string;
  /** The deterministic mock-AI summary, exactly as generated. */
  generatedSummary: PeriodSection[];
  /** What the employee reviewed and may have corrected. */
  editedSummary: PeriodSection[];
  coverage: { submitted: number; expected: number; missingDates: string[] };
  totals: ReportTimeSnapshot;
  reviewed: boolean;
  acknowledgedIncomplete: boolean;
  status: "draft" | "submitted";
  submittedAt?: ISOInstant;
  pdf?: PdfMetadata;
}

export type EmployeeReport = DailyReportV2 | PeriodReport;

export interface ReportQuery {
  kind?: "daily" | "weekly" | "monthly";
  from?: string;
  to?: string;
  /** Admin only. Employees always get their own reports. */
  employeeId?: string;
  departmentId?: string;
  page?: number;
}

export interface ReportsApi {
  generatePeriod(input: {
    kind: "weekly" | "monthly";
    from: string;
    regenerate?: boolean;
  }): Promise<PeriodReport>;
  savePeriodDraft(id: string, input: PeriodDraftInput): Promise<PeriodReport>;
  submitPeriod(id: string): Promise<PeriodReport>;
  /** The caller's report for a day: saved, submitted, or a new auto-filled draft. */
  dailyDraft(date: string): Promise<DailyReportV2>;
  saveDailyDraft(input: DailyDraftInput): Promise<DailyReportV2>;
  submitDaily(id: string): Promise<DailyReportV2>;
  /** Employee: own reports only. */
  mine(query?: ReportQuery): Promise<Page<EmployeeReport>>;
  /** Admin: everyone's submitted reports. */
  list(query?: ReportQuery): Promise<Page<EmployeeReport>>;
  /** The owner or the admin. */
  get(id: string): Promise<EmployeeReport>;
}

export interface PeriodDraftInput {
  editedSummary: PeriodSection[];
  reviewed: boolean;
  acknowledgedIncomplete: boolean;
}

/** A notification written by a Phase 8 workflow for one recipient. */
export interface Notice {
  id: string;
  /** An employee ID, or "admin" for every admin. */
  to: string;
  title: string;
  body: string;
  at: ISOInstant;
}

export interface ProductivityInputs {
  date: string;
  scheduledSeconds: number;
  workingSeconds: number;
  breakSeconds: number;
  meetingSeconds: number;
  approvedOvertimeSeconds: number;
  doneCount: number;
  upcomingCount: number;
  reportSubmitted: boolean;
}

export interface ProductivityScore {
  employeeId: string;
  from: string;
  to: string;
  score: number | null;
  coverage: number;
  eligibleDays: number;
  formulaVersion: "v1";
  inputs: ProductivityInputs[];
  components: Record<string, number>;
  provisional: boolean;
}

export interface ProductivityRank {
  employee: PublicEmployee;
  rank: number | null;
  previousRank?: number;
  score: number | null;
  coverage: number;
}

export type ProductivityPeriod = "weekly" | "monthly" | "all";
export interface ProductivityApi {
  mine(query: { period: ProductivityPeriod }): Promise<ProductivityScore>;
  details(employeeId: string, query: { period: ProductivityPeriod }): Promise<ProductivityScore>;
  leaderboard(query: { period: ProductivityPeriod }): Promise<ProductivityRank[]>;
}
