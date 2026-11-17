import type { CompanySettings, SalaryBreakdown } from "@/types";
import type { AdminCommand, AdminData } from "../admin-c-types";
import type { AdminAttendanceMonth, AttendanceMonth, Page } from "../phase8-types";
import { ApiError, type ApiClient } from "../types";
import { http, request } from "./fetcher";
import { withQuery } from "./work-adapter";

const id = (value: string) => encodeURIComponent(value);
const keyed = () => ({ "Idempotency-Key": crypto.randomUUID() });

function execute(command: AdminCommand): Promise<AdminData> {
  switch (command.kind) {
    case "settings":
      return http.put<AdminData>("/admin/settings", command.value);
    case "increment":
      return request<AdminData>("POST", `/admin/employees/${id(command.employeeId)}/increments`, {
        body: { amount: command.amount, effectiveDate: command.effectiveDate, reason: command.reason },
        headers: keyed(),
      });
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

/** Supplemental contract endpoint; the existing ApiClient has no credential-issuance method. */
export function setTemporaryPassword(
  employeeId: string,
  input: { temporaryPassword: string; reason: string },
): Promise<void> {
  return http.post<void>(`/admin/employees/${id(employeeId)}/temporary-password`, input);
}
