import type {
  AppNotification,
  AttendanceRecord,
  CompanySettings,
  Department,
  Employee,
  JobRole,
  MonthString,
  PointEntry,
  SalaryBreakdown,
  SessionUser,
  ShellStatus,
  TwoFactorSetup,
} from "@/types";
import type { EmployeeSaveInput } from "@/lib/schemas/people";
import type { DashboardData } from "./admin-types";
import type { WorkData, WorkCommand } from "./work-types";
import type { AdminData, AdminCommand, Branding, StellarInput } from "./admin-c-types";
import type { MyCommand, MyCommandResult, MyData } from "./me-types";
import type {
  BreaksApi,
  CalendarApi,
  ComplaintsApi,
  KpiApi,
  LeaveApi,
  MeetingsApi,
  ReportsApi,
  ProductivityApi,
  TasksApi,
} from "./phase8-types";

/**
 * The only door between the UI and data. Feature code calls this interface;
 * nothing outside lib/api/mock imports mock data. Later phases add methods here
 * and the Laravel adapter implements the same contract.
 */
export interface ApiClient {
  tasks: TasksApi;
  leave: LeaveApi;
  calendar: CalendarApi;
  meetings: MeetingsApi;
  breaks: BreaksApi;
  complaints: ComplaintsApi;
  reports: ReportsApi;
  productivity: ProductivityApi;
  kpi: KpiApi;
  admin: { get(): Promise<AdminData>; execute(command: AdminCommand): Promise<AdminData> };
  work: { get(): Promise<WorkData>; execute(command: WorkCommand): Promise<WorkData> };
  /** Employee panel: only the signed-in employee's own data. */
  me: { get(): Promise<MyData>; execute(command: MyCommand): Promise<MyCommandResult> };
  auth: {
    me(): Promise<SessionUser | null>;
    login(username: string, password: string, remember?: boolean): Promise<SessionUser>;
    logout(): Promise<void>;
    /** First login, step 1: replace the temporary password. */
    changePassword(newPassword: string): Promise<SessionUser>;
    /** First login, step 2: key and QR for the authenticator app. */
    twoFactorSetup(): Promise<TwoFactorSetup>;
    confirmTwoFactor(code: string): Promise<SessionUser>;
    /** First login, step 3: the eight backup codes, shown once. */
    backupCodes(): Promise<string[]>;
    finishOnboarding(): Promise<SessionUser>;
    /** Every later login. `code` is a 6-digit code or a backup code. */
    verifyCode(code: string, trustDevice?: boolean): Promise<SessionUser>;
    /** Asks the admin for a new temporary password. Never reveals whether the username exists. */
    requestPasswordReset(username: string): Promise<void>;
    /**
     * Signed-in admin or employee: spend one unused backup code to start changing the
     * authenticator. The session then runs twoFactorSetup → confirmTwoFactor → backupCodes →
     * finishOnboarding; the old authenticator keeps working until the new one is confirmed.
     */
    startAuthenticatorChange(backupCode: string): Promise<void>;
    /**
     * "Confirm it's you": password + authenticator (or one backup) code. The server grants one
     * protected action of this purpose within 5 minutes; the action spends the grant.
     */
    reauthenticate(input: ReauthInput): Promise<void>;
  };
  settings: {
    get(): Promise<CompanySettings>;
    /** Write-only Stellar account + credential. Needs a "credential_admin" re-check first. */
    saveStellar(input: StellarInput): Promise<void>;
  };
  branding: {
    /** Any signed-in user. */
    get(): Promise<Branding>;
    /** Admin: PNG/JPG/WEBP, square, 256-4096 px, at most 1 MB (the server checks again). */
    uploadLogo(file: File): Promise<Branding>;
    /** Admin: back to the built-in logo. */
    removeLogo(): Promise<Branding>;
  };
  shell: {
    status(): Promise<ShellStatus>;
    notifications(): Promise<AppNotification[]>;
    markNotificationsRead(): Promise<AppNotification[]>;
  };
  departments: {
    list(): Promise<Department[]>;
    save(value: Pick<Department, "name"> & { id?: string }): Promise<Department>;
  };
  roles: { list(): Promise<JobRole[]>; save(value: Omit<JobRole, "id"> & { id?: string }): Promise<JobRole> };
  dashboard: { get(): Promise<DashboardData> };
  employees: {
    list(): Promise<Employee[]>;
    get(id: string): Promise<Employee | null>;
    save(value: EmployeeSaveInput, editingId?: string): Promise<Employee>;
    usernameAvailable(username: string, excludeId?: string): Promise<boolean>;
    /** Admin, after a "credential_admin" re-check: new temporary password, user signed out. */
    setTemporaryPassword(employeeId: string, input: TemporaryPasswordInput): Promise<void>;
  };
  points: { listForEmployee(employeeId: string, month: MonthString): Promise<PointEntry[]> };
  attendance: {
    listForEmployee(employeeId: string, month: MonthString): Promise<AttendanceRecord[]>;
    edit(employeeId: string, workDate: string, input: { login_time?: string; logout_time?: string; reason: string }): Promise<AttendanceRecord>;
    corrections(status?: string): Promise<import("@/types").AttendanceCorrection[]>;
    approveCorrection(correctionId: string): Promise<import("@/types").AttendanceCorrection>;
    rejectCorrection(correctionId: string, reason?: string): Promise<import("@/types").AttendanceCorrection>;
    myCorrections(): Promise<import("@/types").AttendanceCorrection[]>;
    requestCorrection(input: { date: string; field: "login" | "logout"; new_time: string; reason: string }): Promise<import("@/types").AttendanceCorrection>;
  };
  fingerprint: {
    employees(): Promise<import("@/types").FingerprintEmployee[]>;
    link(input: { employee_id: string; rams_username: string }): Promise<unknown>;
    addToMachine(input: { employee_id: string }): Promise<unknown>;
    removeFromMachine(input: { employee_id: string }): Promise<unknown>;
    unmatched(): Promise<import("@/types").UnmatchedPunch[]>;
    syncNow(): Promise<{
      status: string;
      error?: string;
      inserted_count?: number;
      duplicate_count?: number;
      unmapped_count?: number;
      message?: string;
    }>;
    status(): Promise<import("@/types").FingerprintStatus>;
    machineUsers(): Promise<import("@/types").MachineUser[]>;
    today(): Promise<import("@/types").TodayAttendanceResponse>;
    importHistory(days?: number): Promise<{ success: boolean; imported_count: number; message: string }>;
  };
  salary: { breakdown(employeeId: string, month: MonthString): Promise<SalaryBreakdown | null> };
}

/** Which protected action a re-check grant unlocks (backend ReauthSerializer choices). */
export type ReauthPurpose = "backup_codes" | "authenticator_move" | "credential_admin";

export interface ReauthInput {
  currentPassword: string;
  /** Required while 2-step verification is on; left out when it is turned off. */
  code?: string;
  purpose: ReauthPurpose;
}

export interface TemporaryPasswordInput {
  temporaryPassword: string;
  reason: string;
}

export interface ApiErrorDetails {
  /** Wrong attempts remaining before the account locks. */
  attemptsLeft?: number;
  /** Minutes until a locked account opens again. */
  lockedMinutes?: number;
}

/** Codes used so far: "validation", "invalid_credentials", "invalid_code", "locked", "unauthenticated". */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: ApiErrorDetails = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}
