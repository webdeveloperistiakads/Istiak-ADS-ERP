import type {
  AttendanceRecord,
  CompanySettings,
  Department,
  Employee,
  MonthString,
  PointEntry,
  TaskStatus,
} from "@/types";
import type { PayrollRow, SalaryChange, SalaryIncrement } from "./admin-c-types";
import type { DailyReportV2, PublicComplaint } from "./phase8-types";
import type { PublicEmployee, RankedEmployee, WorkTask } from "./work-types";

export type LeaderboardPeriod = "weekly" | "monthly" | "all";
export type LeaderboardMetric = "kpi" | "productivity";

/** One salary month of the signed-in employee. */
export interface MyPayrollMonth extends PayrollRow {
  month: MonthString;
}

export interface ComplaintInput {
  subject: string;
  category: string;
  body: string;
  /** Account IDs: employee IDs, or an admin's username. */
  taggedIds: string[];
  hideName: boolean;
}

export interface MySecurity {
  /** Codes that work now: 0 once the set has expired. */
  backupCodesLeft: number;
  /** When the current set stops working, `YYYY-MM-DDTHH:mm+06:00`. Missing: no current set. */
  backupCodesExpireAt?: string;
  backupCodesExpired?: boolean;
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
  /** Their own salary changes, oldest first. Read-only. */
  salaryHistory: SalaryChange[];
  /** The employee's own structured daily reports, drafts included. */
  reports: DailyReportV2[];
  /** Every company complaint, sanitized for this employee. */
  complaints: PublicComplaint[];
  complaintDraft: ComplaintInput | null;
  colleagues: PublicEmployee[];
  leaderboard: Record<LeaderboardMetric, Record<LeaderboardPeriod, RankedEmployee[]>>;
  /** "Task done early" rule, when it is switched on. */
  earlyTaskRule: { hours: number; points: number } | null;
  security: MySecurity;
}

export type MyCommand =
  | { kind: "taskStatus"; id: string; status: TaskStatus }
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
