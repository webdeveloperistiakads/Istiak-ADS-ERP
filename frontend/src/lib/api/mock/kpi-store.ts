import type { KpiCandidate, KpiQuery } from "../phase8-types";
import { ApiError } from "../types";
import { t } from "@/lib/i18n";
import { MOCK_TODAY } from "@/lib/clock";
import { legacyCandidate } from "@/lib/logic/kpi";
import { readAdmin } from "./admin-c-store";
import { readWork, writeWork } from "./work-store";

export function listKpiCandidates(query: KpiQuery = {}): KpiCandidate[] {
  if (query.month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)) {
    throw new ApiError(t("work.invalid"), 422, "validation");
  }
  const work = readWork();
  const history = readAdmin()
    .historicalPoints.filter((point) => point.source.kind === "rule")
    .map(legacyCandidate);
  const candidates = [...(work.kpiCandidates ?? []), ...history];
  return structuredClone(
    candidates.filter(
      (item) =>
        (!query.status || item.status === query.status) &&
        (!query.employeeId || item.employeeId === query.employeeId) &&
        (!query.month || item.eventDate.startsWith(query.month)),
    ),
  );
}

export function decideKpiCandidate(
  id: string,
  input: { status: "approved" | "rejected"; reason?: string },
  adminUsername: string,
): KpiCandidate {
  if (
    !["approved", "rejected"].includes(input.status) ||
    (input.reason?.trim().length ?? 0) > 1000 ||
    (input.status === "rejected" && !input.reason?.trim())
  ) {
    throw new ApiError(t("phase8.kpi.reasonRequired"), 422, "validation");
  }
  const work = readWork();
  const candidate = work.kpiCandidates?.find((item) => item.id === id);
  if (!candidate) throw new ApiError(t("phase8.kpi.notFound"), 404, "not_found");
  if (candidate.status !== "pending") {
    if (
      candidate.status === input.status &&
      (candidate.decisionReason ?? "") === (input.reason?.trim() ?? "")
    ) {
      return structuredClone(candidate);
    }
    throw new ApiError(t("phase8.kpi.alreadyDecided"), 409, "conflict");
  }
  if (
    input.status === "approved" &&
    readAdmin().finalized.some((month) => month.month === candidate.eventDate.slice(0, 7))
  ) {
    throw new ApiError(t("work.payrollFinalized"), 409, "conflict");
  }
  candidate.status = input.status;
  candidate.decidedBy = adminUsername;
  candidate.decidedAt = `${MOCK_TODAY}T05:30:00.000Z`;
  candidate.decisionReason = input.reason?.trim();
  const overtime = work.overtime.find((entry) => `overtime:${entry.id}` === candidate.eventId);
  if (overtime) overtime.kpiStatus = input.status;
  if (input.status === "approved") {
    const entryId = `approved:${candidate.id}`;
    if (!work.points.some((point) => point.candidateId === candidate.id)) {
      work.points.unshift({
        id: entryId,
        candidateId: candidate.id,
        employeeId: candidate.employeeId,
        date: candidate.eventDate,
        points: candidate.proposedPoints,
        reason: candidate.reason,
        source: { kind: "rule", ruleName: candidate.ruleName },
        createdAt: candidate.decidedAt,
        createdBy: adminUsername,
      });
    }
    candidate.appliedEntryId = entryId;
    if (candidate.eventId.startsWith("overtime:")) {
      if (overtime)
        overtime.awarded = work
          .kpiCandidates!.filter((item) => item.status === "approved" && item.eventId === candidate.eventId)
          .reduce((sum, item) => sum + item.proposedPoints, 0);
    }
  }
  // Decision and ledger entry share one storage commit.
  writeWork(work);
  return structuredClone(candidate);
}
