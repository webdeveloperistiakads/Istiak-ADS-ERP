import type { Department, Employee, JobRole, SessionUser, TwoFactorSetup } from "@/types";
import type { DashboardData } from "../admin-types";
import { ApiError, type ApiClient } from "../types";
import type { WorkData } from "../work-types";
import { admin, branding, calendar, salary, settings, setTemporaryPassword } from "./admin-adapter";
import { API_PREFIX, http } from "./fetcher";
import { breaks, complaints, me, meetings, productivity, reports, shell } from "./me-adapter";
import { attendance, fingerprint, kpi, leave, points, tasks, withQuery, workExecute } from "./work-adapter";

/** Live auth (docs/backend/api-contract.md, auth rows). Paths are under /api/v1. */
const auth: ApiClient["auth"] = {
  me: async () => {
    try {
      return await http.get<SessionUser>("/auth/me");
    } catch (error) {
      // The one place a 401 means "signed out" rather than an error.
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  login: (username, password, remember = false) =>
    http.post<SessionUser>("/auth/login", { username, password, remember }),
  logout: () => http.post<void>("/auth/logout"),
  changePassword: (newPassword) => http.post<SessionUser>("/auth/password", { newPassword }),
  twoFactorSetup: () => http.get<TwoFactorSetup>("/auth/two-factor/setup"),
  confirmTwoFactor: (code) => http.post<SessionUser>("/auth/two-factor/confirm", { code }),
  backupCodes: () => http.get<string[]>("/auth/backup-codes"),
  finishOnboarding: () => http.post<SessionUser>("/auth/onboarding/finish"),
  verifyCode: (code, trustDevice = false) => http.post<SessionUser>("/auth/verify", { code, trustDevice }),
  requestPasswordReset: (username) => http.post<void>("/auth/password-reset-requests", { username }),
  startAuthenticatorChange: async (code) => {
    await http.post<unknown>("/me/security/authenticator/move", { code });
  },
  reauthenticate: (input) => http.post<void>("/auth/reauthenticate", input),
};

/** The server-rendered QR for the setup step (private SVG, same-origin session cookie). */
export const twoFactorQrUrl = `${API_PREFIX}/auth/two-factor/qr`;

const id = (value: string) => encodeURIComponent(value);

/** Live reads: aggregates plus the People lists (docs/backend/api-contract.md rows). */
const dashboard: ApiClient["dashboard"] = { get: () => http.get<DashboardData>("/admin/dashboard") };
const workGet: Pick<ApiClient["work"], "get"> = { get: () => http.get<WorkData>("/admin/work") };

const departments: ApiClient["departments"] = {
  list: () => http.get<Department[]>("/admin/departments"),
  save: ({ id: existing, name }) =>
    existing
      ? http.patch<Department>(`/admin/departments/${id(existing)}`, { name })
      : http.post<Department>("/admin/departments", { name }),
};

const roles: ApiClient["roles"] = {
  list: () => http.get<JobRole[]>("/admin/roles"),
  save: ({ id: existing, ...body }) =>
    existing
      ? http.patch<JobRole>(`/admin/roles/${id(existing)}`, body)
      : http.post<JobRole>("/admin/roles", body),
};

const employees: ApiClient["employees"] = {
  list: () => http.get<Employee[]>("/admin/employees"),
  get: async (employeeId) => {
    try {
      return await http.get<Employee>(`/admin/employees/${id(employeeId)}`);
    } catch (error) {
      // Contract: an authorized missing employee is null, not an error.
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  save: ({ tempPassword, ...value }, editingId) =>
    editingId
      ? http.patch<Employee>(`/admin/employees/${id(editingId)}`, value)
      : http.post<Employee>("/admin/employees", tempPassword ? { ...value, tempPassword } : value),
  usernameAvailable: (username, excludeId) =>
    http.get<boolean>(withQuery("/admin/employees/username-available", { username, excludeId })),
  setTemporaryPassword,
};

export const httpAdapter: ApiClient = {
  auth,
  dashboard,
  departments,
  roles,
  employees,
  admin,
  calendar,
  salary,
  settings,
  branding,
  tasks,
  leave,
  kpi,
  points,
  attendance,
  fingerprint,
  work: { ...workGet, ...workExecute },
  me,
  meetings,
  breaks,
  complaints,
  reports,
  productivity,
  shell,
};
