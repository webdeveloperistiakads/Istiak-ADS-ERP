import { t } from "@/lib/i18n";
import type { AttendanceRecord, PointEntry } from "@/types";
import type { KpiCandidate, LeaveRequest } from "../phase8-types";
import { ApiError, type ApiClient } from "../types";
import type { WorkCommand, WorkData, WorkTask } from "../work-types";
import { http, request } from "./fetcher";

/** Work writes plus tasks, leave, KPI, points and attendance (docs/backend/api-contract.md rows). */

const id = (value: string) => encodeURIComponent(value);

/** GET inputs travel as query parameters; empty values are left out. */
export function withQuery(path: string, params: object = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** One key per create intent; the fetcher's CSRF retry resends the same headers. */
const newKey = () => crypto.randomUUID();
const keyed = (key: string) => ({ "Idempotency-Key": key });

interface SyncReceipt {
  id: string;
  status: string;
}
interface SyncStatus extends SyncReceipt {
  error?: string;
}

export const SYNC_POLL_MS = 1000;
const SYNC_POLL_LIMIT = 60;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sync is asynchronous: 202 receipt, poll the status, then the fresh WorkData. */
async function sync(): Promise<WorkData> {
  const receipt = await request<SyncReceipt>("POST", "/admin/attendance/sync", {
    body: {},
    headers: keyed(newKey()),
  });
  for (let attempt = 0; attempt < SYNC_POLL_LIMIT; attempt += 1) {
    const status = await http.get<SyncStatus>(withQuery("/admin/attendance/sync-status", { id: receipt.id }));
    if (status.status === "succeeded") return http.get<WorkData>("/admin/work");
    if (status.status === "failed") {
      throw new ApiError(status.error || t("api.unexpected"), 503, "upstream_unavailable");
    }
    await wait(SYNC_POLL_MS);
  }
  throw new ApiError(t("api.unexpected"), 503, "upstream_unavailable");
}

function execute(command: WorkCommand): Promise<WorkData> {
  switch (command.kind) {
    case "sync":
      return sync();
    case "overtime":
      return http.post<WorkData>("/admin/overtime/decision", { ids: command.ids, status: command.status });
    case "rule": {
      // Saved rules carry a version; a rule without id or version is new.
      const { value } = command;
      if (value.id && value.version !== undefined) {
        return http.put<WorkData>(`/admin/kpi/rules/${id(value.id)}`, value);
      }
      return request<WorkData>("POST", "/admin/kpi/rules", { body: value, headers: keyed(newKey()) });
    }
    case "deleteRule":
      return http.delete<WorkData>(`/admin/kpi/rules/${id(command.id)}`);
    case "manual":
      return request<WorkData>("POST", "/admin/points/manual", {
        body: command.value,
        headers: keyed(command.idempotencyKey),
      });
  }
}

export const workExecute: Pick<ApiClient["work"], "execute"> = { execute };

export const tasks: ApiClient["tasks"] = {
  mine: () => http.get<WorkTask[]>("/me/tasks"),
  create: (input) => request<WorkTask>("POST", "/me/tasks", { body: input, headers: keyed(newKey()) }),
  reschedule: (taskId, due) => http.patch<WorkTask>(`/me/tasks/${id(taskId)}/date`, { due }),
  setStatus: (taskId, status) => http.patch<WorkTask>(`/me/tasks/${id(taskId)}/status`, { status }),
  start: (taskId) => http.post<WorkTask>(`/tasks/${id(taskId)}/start`, {}),
  decline: (taskId, input) =>
    http.post<WorkTask>(`/tasks/${id(taskId)}/decline`, {
      reason: input.reason,
      face_to_face_confirmed: input.faceToFaceConfirmed,
    }),
};

export const leave: ApiClient["leave"] = {
  mine: () => http.get<LeaveRequest[]>("/me/leave"),
  apply: (input) => request<LeaveRequest>("POST", "/me/leave", { body: input, headers: keyed(newKey()) }),
  list: (query) => http.get<LeaveRequest[]>(withQuery("/admin/leave", query)),
  decide: (leaveId, input) => http.post<LeaveRequest>(`/admin/leave/${id(leaveId)}/decision`, input),
};

export const kpi: ApiClient["kpi"] = {
  candidates: (query) => http.get<KpiCandidate[]>(withQuery("/admin/kpi/candidates", query)),
  mine: (query) => http.get<KpiCandidate[]>(withQuery("/me/kpi/candidates", query)),
  decide: (candidateId, { status, reason }) =>
    http.post<KpiCandidate>(`/admin/kpi/candidates/${id(candidateId)}/decision`, { status, reason }),
};

export const points: ApiClient["points"] = {
  listForEmployee: (employeeId, month) =>
    http.get<PointEntry[]>(withQuery(`/employees/${id(employeeId)}/points`, { month })),
};

export const attendance: ApiClient["attendance"] = {
  listForEmployee: (employeeId, month) =>
    http.get<AttendanceRecord[]>(withQuery(`/employees/${id(employeeId)}/attendance`, { month })),
  edit: (employeeId, workDate, input) =>
    http.patch<AttendanceRecord>(`/admin/attendance/${id(employeeId)}/${id(workDate)}`, input),
  corrections: (status) =>
    http.get<import("@/types").AttendanceCorrection[]>(withQuery("/admin/attendance/corrections", { status })),
  approveCorrection: (correctionId) =>
    http.post<import("@/types").AttendanceCorrection>(`/admin/attendance/corrections/${id(correctionId)}/approve`, {}),
  rejectCorrection: (correctionId, reason) =>
    http.post<import("@/types").AttendanceCorrection>(`/admin/attendance/corrections/${id(correctionId)}/reject`, { reason }),
  myCorrections: () =>
    http.get<import("@/types").AttendanceCorrection[]>("/me/attendance/corrections"),
  requestCorrection: (input) =>
    http.post<import("@/types").AttendanceCorrection>("/me/attendance/corrections", input),
};

export const fingerprint: ApiClient["fingerprint"] = {
  employees: () => http.get<import("@/types").FingerprintEmployee[]>("/admin/fingerprint/employees"),
  link: (input) => http.post("/admin/fingerprint/link", input),
  addToMachine: (input) => http.post("/admin/fingerprint/add-to-machine", input),
  removeFromMachine: (input) => http.post("/admin/fingerprint/remove-from-machine", input),
  unmatched: () => http.get<import("@/types").UnmatchedPunch[]>("/admin/fingerprint/unmatched"),
  syncNow: () => http.post("/admin/fingerprint/sync-now", {}, { timeoutMs: 60_000 }),
  status: () => http.get<import("@/types").FingerprintStatus>("/admin/fingerprint/status"),
  machineUsers: () =>
    http
      .get<
        import("@/types").MachineUser[] | { results: import("@/types").MachineUser[] }
      >("/admin/fingerprint/machine-users")
      .then((r) => (Array.isArray(r) ? r : (r?.results ?? []))),
  today: () => http.get<import("@/types").TodayAttendanceResponse>("/admin/fingerprint/today"),
  importHistory: (days = 30) =>
    http.post<{ success: boolean; imported_count: number; message: string }>("/admin/fingerprint/import-history", { days }),
};
