import type { AppNotification, ShellStatus } from "@/types";
import type { MyCommand, MyCommandResult, MyData } from "../me-types";
import type {
  BreakEntry,
  DailyReportV2,
  EmployeeReport,
  MeetingEntry,
  MentionAccount,
  Page,
  PeriodReport,
  ProductivityRank,
  ProductivityScore,
  PublicComplaint,
} from "../phase8-types";
import type { Complaint } from "../admin-c-types";
import type { ApiClient } from "../types";
import { http, request } from "./fetcher";
import { tasks, withQuery } from "./work-adapter";

const id = (value: string) => encodeURIComponent(value);
const keyed = () => ({ "Idempotency-Key": crypto.randomUUID() });

async function execute(command: MyCommand): Promise<MyCommandResult> {
  switch (command.kind) {
    case "taskStatus":
      await tasks.setStatus(command.id, command.status);
      return { data: await http.get<MyData>("/me") };
    case "saveComplaintDraft":
      return http.put<MyCommandResult>("/me/complaint-draft", command.value);
    case "sendComplaint":
      return request<MyCommandResult>("POST", "/me/complaints", { body: command.value, headers: keyed() });
    case "changePassword":
      return http.post<MyCommandResult>("/me/password", { current: command.current, next: command.next });
    case "moveAuthenticator":
      return http.post<MyCommandResult>("/me/security/authenticator/move");
    case "regenerateBackupCodes":
      return http.post<MyCommandResult>("/me/security/backup-codes/regenerate");
  }
}

export const me: ApiClient["me"] = { get: () => http.get<MyData>("/me"), execute };

export const meetings: ApiClient["meetings"] = {
  mine: (range) => http.get<MeetingEntry[]>(withQuery("/me/meetings", range)),
  save: ({ id: existing, ...body }) =>
    existing
      ? http.patch<MeetingEntry>(`/me/meetings/${id(existing)}`, body)
      : request<MeetingEntry>("POST", "/me/meetings", { body, headers: keyed() }),
  list: (query) => http.get<MeetingEntry[]>(withQuery("/admin/meetings", query)),
};

export const breaks: ApiClient["breaks"] = {
  mine: (range) => http.get<BreakEntry[]>(withQuery("/me/breaks", range)),
  active: () => http.get<BreakEntry | null>("/me/breaks/active"),
  start: () => request<BreakEntry>("POST", "/me/breaks/start", { body: {}, headers: keyed() }),
  stop: (breakId) => http.post<BreakEntry>(`/me/breaks/${id(breakId)}/stop`),
  listActive: () => http.get<BreakEntry[]>("/admin/breaks/active"),
  list: (range) => http.get<BreakEntry[]>(withQuery("/admin/breaks", range)),
  end: (breakId, input) => http.post<BreakEntry>(`/admin/breaks/${id(breakId)}/end`, input),
};

export const complaints: ApiClient["complaints"] = {
  listPublic: (query) => http.get<Page<PublicComplaint>>(withQuery("/complaints", query)),
  getPublic: (complaintId) => http.get<PublicComplaint>(`/complaints/${id(complaintId)}`),
  mentionAccounts: () => http.get<MentionAccount[]>("/accounts/mentions"),
  setStatus: (complaintId, input) =>
    http.patch<Complaint>(`/admin/complaints/${id(complaintId)}/status`, input),
};

export const reports: ApiClient["reports"] = {
  dailyDraft: (date) => http.get<DailyReportV2>(`/me/reports/daily/${id(date)}/draft`),
  saveDailyDraft: (input) => http.put<DailyReportV2>("/me/reports/daily", input),
  submitDaily: (reportId) => http.post<DailyReportV2>(`/me/reports/daily/${id(reportId)}/submit`),
  generatePeriod: ({ regenerate = false, ...input }) =>
    http.post<PeriodReport>("/me/reports/periods/generate", { ...input, regenerate }),
  savePeriodDraft: (reportId, input) => http.put<PeriodReport>(`/me/reports/periods/${id(reportId)}`, input),
  submitPeriod: (reportId) => http.post<PeriodReport>(`/me/reports/periods/${id(reportId)}/submit`),
  mine: (query) => http.get<Page<EmployeeReport>>(withQuery("/me/reports", query)),
  list: (query) => http.get<Page<EmployeeReport>>(withQuery("/admin/reports", query)),
  get: (reportId) => http.get<EmployeeReport>(`/reports/${id(reportId)}`),
};

export const productivity: ApiClient["productivity"] = {
  mine: (query) => http.get<ProductivityScore>(withQuery("/me/productivity", query)),
  details: (employeeId, query) =>
    http.get<ProductivityScore>(withQuery(`/admin/employees/${id(employeeId)}/productivity`, query)),
  leaderboard: (query) => http.get<ProductivityRank[]>(withQuery("/leaderboards/productivity", query)),
};

export const shell: ApiClient["shell"] = {
  status: () => http.get<ShellStatus>("/admin/shell/status"),
  notifications: () => http.get<AppNotification[]>("/notifications"),
  markNotificationsRead: () => http.post<AppNotification[]>("/notifications/read-all"),
};
