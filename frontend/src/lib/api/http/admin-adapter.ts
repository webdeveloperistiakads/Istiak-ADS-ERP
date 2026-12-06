import type { CompanySettings, SalaryBreakdown } from "@/types";
import type { AdminCommand, AdminData, Branding, SalaryChangeInput } from "../admin-c-types";
import type { AdminAttendanceMonth, AttendanceMonth, Page } from "../phase8-types";
import { ApiError, type ApiClient, type TemporaryPasswordInput } from "../types";
import { API_PREFIX, http, request } from "./fetcher";
import { withQuery } from "./work-adapter";

const id = (value: string) => encodeURIComponent(value);
const keyed = () => ({ "Idempotency-Key": crypto.randomUUID() });

const salaryBody = ({ amount, changeType, effectiveMonth, reason }: SalaryChangeInput) => ({
  amount,
  changeType,
  effectiveMonth,
  reason,
});

function execute(command: AdminCommand): Promise<AdminData> {
  switch (command.kind) {
    case "settings":
      return http.put<AdminData>("/admin/settings", command.value);
    case "increment":
      return request<AdminData>("POST", `/admin/employees/${id(command.employeeId)}/increments`, {
        body: { amount: command.amount, effectiveDate: command.effectiveDate, reason: command.reason },
        headers: keyed(),
      });
    case "salaryChange":
      return http.post<AdminData>(`/admin/employees/${id(command.employeeId)}/salary-changes`, salaryBody(command));
    case "salaryChangeEdit":
      return http.put<AdminData>(`/admin/salary-changes/${id(command.id)}`, salaryBody(command));
    case "salaryBulk":
      return http.post<AdminData>("/admin/salary-changes/bulk", {
        effectiveMonth: command.effectiveMonth,
        items: command.items,
      });
    case "salaryChangeDelete":
      return request<AdminData>("DELETE", `/admin/salary-changes/${id(command.id)}`);
    case "finalize":
      return request<AdminData>("POST", `/admin/payroll/${id(command.month)}/finalize`, {
        body: {},
        headers: keyed(),
      });
    case "reply":
      return http.post<AdminData>(`/admin/complaints/${id(command.id)}/messages`, {
        body: command.body,
        internal: command.internal,
      });
    case "reset2fa":
      return request<AdminData>("POST", `/admin/employees/${id(command.employeeId)}/two-factor/reset`, {
        body: { reason: command.reason },
        headers: keyed(),
      });
  }
}

export const admin: ApiClient["admin"] = { get: () => http.get<AdminData>("/admin"), execute };

export const settings: ApiClient["settings"] = {
  get: () => http.get<CompanySettings>("/admin/settings/company"),
  saveStellar: async (input) => {
    await http.put<unknown>("/admin/integrations/stellar", input);
  },
};

interface BrandingBody {
  companyName: string;
  logoVersion: string | null;
}

/** The versioned logo URL: a new upload changes `v`, so no cache ever shows the old logo. */
export function logoUrl(version: string | null): string | null {
  return version ? `${API_PREFIX}/company/logo?v=${encodeURIComponent(version)}` : null;
}

const toBranding = ({ companyName, logoVersion }: BrandingBody): Branding => ({
  companyName,
  logoUrl: logoUrl(logoVersion),
});

export const branding: ApiClient["branding"] = {
  get: async () => toBranding(await http.get<BrandingBody>("/company/branding")),
  uploadLogo: async (file) => {
    const body = new FormData();
    body.append("file", file);
    return toBranding(await request<BrandingBody>("POST", "/admin/settings/logo", { body }));
  },
  removeLogo: async () => toBranding(await http.delete<BrandingBody>("/admin/settings/logo")),
};

export const calendar: ApiClient["calendar"] = {
  mine: (month) => http.get<AttendanceMonth>(withQuery("/me/attendance", { month })),
  list: (month, query) =>
    http.get<Page<AdminAttendanceMonth>>(withQuery("/admin/attendance", { ...query, month })),
};

export const salary: ApiClient["salary"] = {
  breakdown: async (employeeId, month) => {
    try {
      return await http.get<SalaryBreakdown>(withQuery(`/employees/${id(employeeId)}/salary`, { month }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
};

/** Needs a "credential_admin" re-check grant first (auth.reauthenticate). */
export function setTemporaryPassword(employeeId: string, input: TemporaryPasswordInput): Promise<void> {
  return http.post<void>(`/admin/employees/${id(employeeId)}/temporary-password`, input);
}
