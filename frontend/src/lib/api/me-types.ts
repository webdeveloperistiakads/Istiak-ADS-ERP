import type {
  AttendanceRecord,
  CompanySettings,
  ComplaintStatus,
  Department,
  Employee,
  MonthString,
  PointEntry,
  TaskStatus,
} from "@/types";
import type { DailyReport, PayrollRow, SalaryIncrement } from "./admin-c-types";
import type { PublicEmployee, RankedEmployee, WorkTask } from "./work-types";

export type LeaderboardPeriod = "weekly" | "monthly" | "all";
export type LeaderboardMetric = "kpi" | "productivity";

/** One salary month of the signed-in employee. */
export interface MyPayrollMonth extends PayrollRow {
  month: MonthString;
}

/** A complaint as its author or a tagged colleague may see it. */
export interface MyComplaint {
  id: string;
  title: string;
  category: string;
  status: ComplaintStatus;
  raisedAt: string;
  /** True when the viewer raised it; false when the viewer is only tagged. */
  mine: boolean;
  /** "Anonymous" when the author hid their name from tagged people. */
  authorName: string;
  taggedNames: string[];
  /** Latest reply from someone else, never an internal note. */
  lastReply?: { author: string; body: string };
}

export interface ComplaintInput {
  subject: string;
  category: string;
  body: string;
  taggedIds: string[];
  hideName: boolean;
}

export interface MySecurity {
  backupCodesLeft: number;
  /** `YYYY-MM-DDTHH:mm` of the last sign-in. */
  lastLogin?: string;
  passwordChangedOn: string;
  twoFactorSetOn?: string;
  authenticatorDevice: string;
}

/**
 * Everything the employee panel shows. Built for one person: no other
 * employee's salary, attendance, tasks or point history is included. The
 * leaderboard carries names and ranking totals only.
 */
export interface MyData {
  employee: Employee;
  roleName: string;
  departments: Department[];
  settings: CompanySettings;
  tasks: WorkTask[];
  attendance: AttendanceRecord[];
  points: PointEntry[];
  /** Oldest first; the last entry is the open month. */
  payroll: MyPayrollMonth[];
  increments: SalaryIncrement[];
  reports: DailyReport[];
  complaints: MyComplaint[];
  complaintDraft: ComplaintInput | null;
  colleagues: PublicEmployee[];
  leaderboard: Record<LeaderboardMetric, Record<LeaderboardPeriod, RankedEmployee[]>>;
  /** "Task done early" rule, when it is switched on. */
  earlyTaskRule: { hours: number; points: number } | null;
  security: MySecurity;
}

export type MyCommand =
  | { kind: "taskStatus"; id: string; status: TaskStatus }
  | { kind: "submitReport"; fileName: string; fileSize: number; fileType: string; note: string }
  | { kind: "saveComplaintDraft"; value: ComplaintInput }
  | { kind: "sendComplaint"; value: ComplaintInput }
  | { kind: "changePassword"; current: string; next: string }
  | { kind: "moveAuthenticator" }
  | { kind: "regenerateBackupCodes" };

export interface MyCommandResult {
  data: MyData;
  /** Only after "regenerateBackupCodes": the new codes, shown once. */
  backupCodes?: string[];
}
