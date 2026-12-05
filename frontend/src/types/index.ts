// Shared frontend contracts. Feature-specific view models live in features/<feature>.

export type UserRole = "admin" | "employee";
export type Weekday = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export type TaskStatus =
  | "pending"
  | "in_progress"
  | "done"
  | "blocked"
  | "pending_activation"
  | "not_started"
  | "declined";
/** Progress of a complaint. Only the admin changes it. */
export type ComplaintResolution = "review" | "resolved" | "unsolved";
/** Whether the admin found the complaint valid. Independent of its progress. */
export type ComplaintValidity = "unassessed" | "valid" | "invalid";
/** Kept as a name for the progress status shown in badges and lists. */
export type ComplaintStatus = ComplaintResolution;
export type AttendanceStatus = "on_time" | "late" | "absent" | "leave";
/** Daily record status also covers days nobody is expected in. */
export type DayStatus = AttendanceStatus | "weekly_off";

export type AvatarTone = "sky" | "lavender" | "mint" | "peach" | "pink" | "slate" | "gold";

/** Calendar date `YYYY-MM-DD` and 24-hour local time `HH:mm` (Asia/Dhaka). */
export type DateString = string;
export type TimeString = string;
/** Payroll month `YYYY-MM`. */
export type MonthString = string;

export interface Department {
  id: string;
  name: string;
  /** Short name used where space is tight, e.g. "Digital Mktg". */
  shortName?: string;
  leadId?: string;
}

/** Job title, shown as "Role / Post". Not a permission role. */
export interface JobRole {
  id: string;
  name: string;
  departmentId: string;
}

export interface Employee {
  /** Employee ID, e.g. "IA-1024". */
  id: string;
  fullName: string;
  username: string;
  departmentId: string;
  roleId: string;
  joiningDate?: DateString;
  baseSalary: number;
  officeStart: TimeString;
  officeEnd: TimeString;
  weeklyOff: Weekday[];
  fingerprintId?: string;
  status: "active" | "on_leave";
  twoFactor: "on" | "not_set";
  todayStatus: AttendanceStatus;
  avatarTone: AvatarTone;
  workingHours?: number;
  graceMinutes?: number;
  reportsTo?: string;
}

export interface SessionUser {
  username: string;
  role: UserRole;
  fullName: string;
  /** Line under the name in the user menu. */
  subtitle: string;
  avatarTone: AvatarTone;
  /** Set for employees; admins have no employee record. */
  employeeId?: string;
  /** True while the temporary password is still in use. */
  firstLogin: boolean;
  /** Sign-in step still to complete; "done" once fully signed in. */
  authStep: AuthStep;
  /**
   * Company-wide Google Authenticator switch (server TWO_FACTOR_ENABLED). false = password-only
   * sign-in, and every authenticator screen is hidden. Missing (mock mode) means on.
   */
  twoFactorEnabled?: boolean;
  /** Admins only, signed in: when their current backup-code set stops working. */
  backupCodesExpireAt?: string;
  backupCodesExpired?: boolean;
}

/**
 * First login: new_password → two_factor_setup → backup_codes → done.
 * Every later login: verify → done.
 */
export type AuthStep = "new_password" | "two_factor_setup" | "backup_codes" | "verify" | "done";

export interface TwoFactorSetup {
  /** Shown grouped in fours, e.g. "JBSW Y3DP EHPK 3PXP". */
  setupKey: string;
  /** otpauth:// URI the QR code encodes. */
  otpauthUri: string;
}

export type PointSource = { kind: "rule"; ruleName: string } | { kind: "manual"; by: string };

export interface PointEntry {
  id: string;
  employeeId: string;
  date: DateString;
  time?: TimeString;
  /** Positive = reward, negative = deduction. Never zero. */
  points: number;
  reason: string;
  source: PointSource;
  /** New entries are immutable and retain the responsible account. */
  createdAt?: string;
  createdBy?: string;
  adjustsEntryId?: string;
  candidateId?: string;
}

export interface AttendanceRecord {
  employeeId: string;
  date: DateString;
  checkIn?: TimeString;
  checkOut?: TimeString;
  status: DayStatus;
  overtimeMinutes?: number;
  /** Set when an approved Paid Leave request covers the day. */
  leaveRequestId?: string;
  source?: string;
  editReason?: string;
  editedBy?: string;
}

/** Month-to-date inputs for payroll. */
export interface MonthlySummary {
  employeeId: string;
  month: MonthString;
  pointsEarned: number;
  /** Stored as a positive count of deducted points. */
  pointsDeducted: number;
  lateDays: number;
}

export interface SalaryPolicy {
  /** BDT per point. */
  pointValue: number;
  /** Late days that cost one day's salary. */
  latesPerDeduction: number;
  /** One day's salary = base ÷ this. */
  salaryDayDivisor: number;
  /** Minutes after office start before a check-in counts as late. */
  graceMinutes: number;
}

export interface SalaryBreakdown {
  base: number;
  bonus: number;
  pointDeductions: number;
  lateDeductionDays: number;
  lateDeductions: number;
  dayRate: number;
  net: number;
}

export interface CompanySettings extends SalaryPolicy {
  name: string;
  timezone: string;
  currency: string;
  officeStart: TimeString;
  officeEnd: TimeString;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  /** Short relative label, e.g. "35 min ago". */
  when: string;
  read: boolean;
  relatedType?: string;
  relatedId?: string;
}

/** Small live facts the app shell shows on every page. */
export interface ShellStatus {
  scannerOnline: boolean;
  lastSync: TimeString;
  openComplaints: number;
  linked?: boolean;
  syncError?: boolean;
}

export interface FingerprintEmployee {
  id: string;
  name: string;
  department: string;
  role: string;
  rams_username: string;
  fingerprint_status: "not_linked" | "added_to_machine" | "active";
  last_punch?: string | null;
}

export interface SuggestedEmployee {
  id: string;
  name: string;
  department: string;
  score?: number;
}

export interface UnmatchedPunch {
  id: number;
  registration_id: string;
  rams_username: string;
  user_name?: string;
  department?: string;
  punch_count?: number;
  last_punch?: string;
  punched_at: string;
  device_id: string;
  suggested_employee?: SuggestedEmployee | null;
}

export interface StellarDevice {
  device_id: string;
  unit_name: string;
  last_activity: string;
  status: "online" | "offline" | "seen";
}

export interface FingerprintStatus {
  /** False when STELLAR_CLIENT=disabled on the server. */
  enabled?: boolean;
  configured: boolean;
  last_sync?: string | null;
  last_error: string;
  devices: StellarDevice[];
  device_ids: string[];
  scheduler_active?: boolean;
  sync_interval_minutes?: number;
  next_sync_at?: string | null;
  stale?: boolean;
}

export interface MachineUser {
  id: number;
  registration_id: string;
  name_on_machine: string;
  department: string;
  phone?: string;
  device_id: string;
  last_seen_at?: string | null;
  last_punch?: string | null;
  is_linked: boolean;
  employee?: {
    id: string;
    name: string;
    department: string;
  } | null;
  suggested_employee?: SuggestedEmployee | null;
}

export interface TodayAttendanceSummary {
  present: number;
  not_punched: number;
  on_leave: number;
  off_day: number;
  total: number;
}

export interface TodayAttendancePunchedIn {
  id: number;
  registration_id: string;
  name: string;
  is_linked: boolean;
  employee_id?: string | null;
  department: string;
  first_punch: string;
  last_punch?: string | null;
  is_logged_out: boolean;
  is_late: boolean;
  office_start: string;
}

export interface TodayAttendanceNotPunched {
  registration_id: string;
  name: string;
  is_linked: boolean;
  employee_id?: string | null;
  employee_name?: string | null;
  department: string;
  office_start: string;
  status: "not_punched";
}

export interface TodayAttendanceOnLeave {
  employee_id: string;
  name: string;
  department: string;
  leave_type: string;
  status: "on_leave";
}

export interface TodayAttendanceOffDay {
  employee_id: string;
  name: string;
  department: string;
  status: "off_day";
}

export interface TodayAttendanceResponse {
  work_date: string;
  as_of?: string | null;
  summary: TodayAttendanceSummary;
  punched_in: TodayAttendancePunchedIn[];
  not_punched: TodayAttendanceNotPunched[];
  on_leave: TodayAttendanceOnLeave[];
  off_day: TodayAttendanceOffDay[];
}

export interface AttendanceCorrection {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  workDate: string;
  field: "login" | "logout";
  oldTime?: string | null;
  newTime: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "admin_edit";
  requestedAt: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  decisionReason?: string;
}

