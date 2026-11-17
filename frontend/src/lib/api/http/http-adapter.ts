import { t } from "@/lib/i18n";
import type { SessionUser, TwoFactorSetup } from "@/types";
import { ApiError, type ApiClient } from "../types";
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

/** Every namespace except auth: each method rejects until its screen is wired to the server. */
function pending(area: string): Record<string, (...args: unknown[]) => Promise<never>> {
  return new Proxy(
    {},
    {
      get: (_, method) =>
        typeof method === "string" ? () => Promise.reject(notConnected(`${area}.${method}`)) : undefined,
    },
  );
}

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
  "admin",
  "work",
  "me",
  "settings",
  "shell",
  "departments",
  "roles",
  "dashboard",
  "employees",
  "points",
  "attendance",
  "salary",
] as const;

export const httpAdapter = {
  ...Object.fromEntries(areas.map((area) => [area, pending(area)])),
  auth,
} as unknown as ApiClient;
