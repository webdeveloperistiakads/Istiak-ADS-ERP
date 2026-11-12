import type { AttendanceRecord, Employee, TaskStatus } from "@/types";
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

export interface KpiQuery { status?: Decision; employeeId?: string; month?: string }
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

/** A notification written by a Phase 8 workflow for one recipient. */
export interface Notice {
  id: string;
  /** An employee ID, or "admin" for every admin. */
  to: string;
  title: string;
  body: string;
  at: ISOInstant;
}
