import { nowInstant } from "@/lib/clock";
import { formatDayMonth } from "@/lib/format";
import { t } from "@/lib/i18n";
import { leaveConflict } from "@/lib/logic/leave";
import { decisionSchema, leaveSchema } from "@/lib/schemas/leave";
import type { LeaveInput, LeaveQuery, LeaveRequest } from "../phase8-types";
import { ApiError } from "../types";
import { readAdmin } from "./admin-c-store";
import { addNotice, readPhase8, writePhase8 } from "./phase8-store";
import { readPeople } from "./store";
import { readWork } from "./work-store";

const invalid = (message = t("work.invalid")) => new ApiError(message, 422, "validation");
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function nextId(requests: LeaveRequest[]): string {
  const highest = Math.max(0, ...requests.map((request) => Number(request.id.replace(/\D/g, "")) || 0));
  return "L-" + String(highest + 1).padStart(4, "0");
}

export function rangeLabel(request: Pick<LeaveRequest, "from" | "to">): string {
  if (request.from === request.to) return formatDayMonth(request.from);
  return `${formatDayMonth(request.from)} – ${formatDayMonth(request.to)}`;
}

export function listLeave(query: LeaveQuery = {}): LeaveRequest[] {
  if (query.month && !monthPattern.test(query.month)) throw invalid();
  const month = query.month;
  return readPhase8()
    .leave.filter(
      (request) =>
        (!query.employeeId || request.employeeId === query.employeeId) &&
        (!query.status || request.status === query.status) &&
        (!month || (request.from.slice(0, 7) <= month && request.to.slice(0, 7) >= month)),
    )
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

export function applyForLeave(employeeId: string, input: LeaveInput): LeaveRequest {
  const parsed = leaveSchema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message);
  const employee = readPeople().employees.find((item) => item.id === employeeId);
  if (!employee) throw invalid();

  const data = readPhase8();
  const conflict = leaveConflict({
    input: parsed.data,
    employee,
    requests: data.leave,
    attendance: readWork().attendance,
    finalizedMonths: readAdmin().finalized.map((item) => item.month),
  });
  if (conflict === "overlap" || conflict === "finalized") {
    throw new ApiError(t(`phase8.leave.error.${conflict}`), 409, "conflict");
  }
  if (conflict) throw invalid(t(`phase8.leave.error.${conflict}`));

  const request: LeaveRequest = {
    id: nextId(data.leave),
    employeeId,
    from: parsed.data.from,
    to: parsed.data.to,
    reason: parsed.data.reason,
    type: "paid",
    status: "pending",
    requestedAt: nowInstant(),
  };
  data.leave.unshift(request);
  addNotice(data, {
    id: `leave-request:${request.id}`,
    to: "admin",
    title: t("phase8.leave.notice.requested", { name: employee.fullName }),
    body: `${rangeLabel(request)} · ${request.reason}`,
  });
  writePhase8(data);
  return structuredClone(request);
}

export function decideLeave(
  id: string,
  input: { status: "approved" | "rejected"; reason?: string },
  adminUsername: string,
): LeaveRequest {
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) throw invalid(t("phase8.leave.reasonRequired"));
  const data = readPhase8();
  const request = data.leave.find((item) => item.id === id);
  if (!request) throw new ApiError(t("phase8.leave.notFound"), 404, "not_found");

  const reason = parsed.data.reason || undefined;
  if (request.status !== "pending") {
    // The same decision sent twice returns the saved result with no new effects.
    const same = request.status === parsed.data.status && (request.decisionReason ?? "") === (reason ?? "");
    if (same) return structuredClone(request);
    throw new ApiError(t("phase8.leave.alreadyDecided"), 409, "conflict");
  }

  request.status = parsed.data.status;
  request.decidedBy = adminUsername;
  request.decidedAt = nowInstant();
  request.decisionReason = reason;
  const approved = request.status === "approved";
  addNotice(data, {
    id: `leave-decision:${request.id}`,
    to: request.employeeId,
    title: t(approved ? "phase8.leave.notice.approved" : "phase8.leave.notice.rejected"),
    body: reason ? `${rangeLabel(request)} · ${reason}` : rangeLabel(request),
  });
  // The decision and its notification share one storage write.
  writePhase8(data);
  return structuredClone(request);
}
