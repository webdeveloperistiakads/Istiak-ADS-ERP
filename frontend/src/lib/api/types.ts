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
} from "@/types";

/**
 * The only door between the UI and data. Feature code calls this interface;
 * nothing outside lib/api/mock imports mock data. Later phases add methods here
 * and the Laravel adapter implements the same contract.
 */
export interface ApiClient {
  auth: {
    me(): Promise<SessionUser | null>;
    login(username: string, password: string): Promise<SessionUser>;
    logout(): Promise<void>;
  };
  settings: { get(): Promise<CompanySettings> };
  shell: {
    status(): Promise<ShellStatus>;
    notifications(): Promise<AppNotification[]>;
  };
  departments: { list(): Promise<Department[]> };
  roles: { list(): Promise<JobRole[]> };
  employees: {
    list(): Promise<Employee[]>;
    get(id: string): Promise<Employee | null>;
  };
  points: { listForEmployee(employeeId: string, month: MonthString): Promise<PointEntry[]> };
  attendance: {
    listForEmployee(employeeId: string, month: MonthString): Promise<AttendanceRecord[]>;
  };
  salary: { breakdown(employeeId: string, month: MonthString): Promise<SalaryBreakdown | null> };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
