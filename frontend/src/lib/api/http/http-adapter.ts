import { t } from "@/lib/i18n";
import type { Department, Employee, JobRole, SessionUser, TwoFactorSetup } from "@/types";
import type { AdminData } from "../admin-c-types";
import type { DashboardData } from "../admin-types";
import type { MyData } from "../me-types";
import { ApiError, type ApiClient } from "../types";
import type { WorkData } from "../work-types";
import { API_PREFIX, http } from "./fetcher";

/** Live auth (docs/api-contract.md, auth rows). Paths are under /api/v1. */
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
};

/** The server-rendered QR for the setup step (private SVG, same-origin session cookie). */
export const twoFactorQrUrl = `${API_PREFIX}/auth/two-factor/qr`;

function notConnected(area: string): ApiError {
  return new ApiError(`${t("api.notConnected")} (${area})`, 501, "not_connected");
}

/** Methods in `live` call the server; every other method rejects until its screen is wired. */
function pending(area: string, live: object = {}): Record<string, unknown> {
  return new Proxy(live as Record<string, unknown>, {
    get: (target, method) => {
      if (typeof method !== "string") return undefined;
      if (method in target) return target[method];
      return () => Promise.reject(notConnected(`${area}.${method}`));
    },
  });
}

const id = (value: string) => encodeURIComponent(value);

/** GET inputs travel as query parameters; undefined values are left out. */
function withQuery(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, value);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** Live reads: aggregates plus the People lists (docs/api-contract.md rows). */
const dashboard: ApiClient["dashboard"] = { get: () => http.get<DashboardData>("/admin/dashboard") };
const adminGet: Pick<ApiClient["admin"], "get"> = { get: () => http.get<AdminData>("/admin") };
const workGet: Pick<ApiClient["work"], "get"> = { get: () => http.get<WorkData>("/admin/work") };
const meGet: Pick<ApiClient["me"], "get"> = { get: () => http.get<MyData>("/me") };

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
  save: (value, editingId) =>
    editingId
      ? http.patch<Employee>(`/admin/employees/${id(editingId)}`, value)
      : http.post<Employee>("/admin/employees", value),
  usernameAvailable: (username, excludeId) =>
    http.get<boolean>(withQuery("/admin/employees/username-available", { username, excludeId })),
};

const areas = [
  "tasks",
  "leave",
  "calendar",
  "meetings",
  "breaks",
  "complaints",
  "reports",
  "productivity",
  "kpi",
  "settings",
  "shell",
  "points",
  "attendance",
  "salary",
] as const;

export const httpAdapter = {
  ...Object.fromEntries(areas.map((area) => [area, pending(area)])),
  auth,
  dashboard,
  departments,
  roles,
  employees,
  admin: pending("admin", adminGet),
  work: pending("work", workGet),
  me: pending("me", meGet),
} as unknown as ApiClient;
