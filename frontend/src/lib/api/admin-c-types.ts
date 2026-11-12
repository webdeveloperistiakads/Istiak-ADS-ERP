import type { AttendanceRecord, CompanySettings, ComplaintStatus, PointEntry, SalaryBreakdown, SalaryPolicy } from "@/types";

export interface AdminSettings extends CompanySettings {
  phone: string;
  address: string;
  lateKpiEnabled: boolean;
  syncInterval: number;
  stellarKey: string;
  notifications: {
    points: boolean; complaints: boolean; overtime: boolean
  };
}

export interface SalaryIncrement {
  id: string;
  employeeId: string;
  effectiveDate: string;
  amount: number;
  reason: string;
}

export interface PayrollRow extends SalaryBreakdown {
  employeeId: string;
  lateDays: number;
  pointsEarned: number;
  pointsDeducted: number;
  /** Approved Paid Leave days in the month. Paid in full: never a deduction. */
  paidLeaveDays?: number;
}

export interface DailyReport {
  id: string;
  employeeId: string;
  date: string;
  submittedAt?: string;
  sizeMb: number;
  pages: string[][];
  summary: string;
}

export interface ComplaintMessage {
  id: string;
  author: string;
  body: string;
  time: string;
  internal: boolean;
}

export interface Complaint {
  id: string;
  title: string;
  category: string;
  employeeId?: string;
  taggedIds: string[];
  /** Tagged people see "Anonymous"; the admin still sees the name. */
  hideName?: boolean;
  raisedAt: string;
  status: ComplaintStatus;
  messages: ComplaintMessage[];
}

export interface AiReport {
  id: string;
  period: "weekly" | "monthly";
  label: string;
  from: string;
  to: string;
  summary: string;
  suggestions: string[];
  departments: {
    departmentId: string; score: number; previous: number
  }[];
  trend: {
    label: string; score: number
  }[];
  tasks: {
    id: string; onTime: boolean
  }[];
  submittedReports: number;
  expectedReports: number;
  lateEvents: string[];
  highlights: {
    employeeId: string; title: string; body: string
  }[];
  attention: {
    employeeId: string; title: string; body: string
  }[];
}

export interface AdminData {
  settings: AdminSettings;
  increments: SalaryIncrement[];
  historicalPoints: PointEntry[];
  reports: DailyReport[];
  aiReports: AiReport[];
  complaints: Complaint[];
  resets: {
    employeeId: string; reason: string; by: string; pending: boolean
  }[];
  security: {
    employeeId: string; backupCodesLeft: number; lastLogin?: string
  }[];
  devices: {
    id: string; name: string; serial: string; location: string; lastPunch: string
  }[];
  finalized: {
    month: string; rows: PayrollRow[]; policy: SalaryPolicy; points: PointEntry[]; attendance: AttendanceRecord[]
  }[];
}

export type AdminCommand =
  | {
    kind: "settings"; value: AdminSettings
  }
  | {
    kind: "increment"; employeeId: string; amount: number; effectiveDate: string; reason: string
  }
  | {
    kind: "finalize"; month: string
  }
  | {
    kind: "complaintStatus"; id: string; status: ComplaintStatus
  }
  | {
    kind: "reply"; id: string; body: string; internal: boolean
  }
  | {
    kind: "reset2fa"; employeeId: string; reason: string
  };
