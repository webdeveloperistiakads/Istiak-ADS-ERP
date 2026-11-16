import { t } from "@/lib/i18n";
import type { BackupCodeState } from "@/lib/auth/backup-codes";
import { nowInstant } from "@/lib/clock";
import type {
  BreakEntry,
  DailyReportV2,
  LeaveRequest,
  MeetingEntry,
  Notice,
  PeriodReport,
} from "../phase8-types";
import { ApiError } from "../types";
import { breaks, leaveRequests, meetings, notices } from "./data/phase8";
import { seedDailyReports } from "./data/phase8-reports";

/**
 * MOCK ONLY. Records of the Phase 8 workflows (leave, notices, …), kept in
 * sessionStorage like the other mock stores. New keys are filled from the
 * seed on read, so data saved by an earlier build keeps working.
 */
export const PHASE8_KEY = "ia.mock.phase8.v1";

export interface Phase8Data {
  leave: LeaveRequest[];
  notices: Notice[];
  meetings: MeetingEntry[];
  breaks: BreakEntry[];
  dailyReports: DailyReportV2[];
  periodReports: PeriodReport[];
  /** Backup-code digests per account. Never the codes themselves. */
  backupCodes: Record<string, BackupCodeState>;
}

const initial = (): Phase8Data =>
  structuredClone({
    leave: leaveRequests,
    notices,
    meetings,
    breaks,
    dailyReports: seedDailyReports(),
    periodReports: [],
    backupCodes: {},
  });

export function readPhase8(): Phase8Data {
  if (typeof window === "undefined") return initial();
  try {
    const raw = window.sessionStorage.getItem(PHASE8_KEY);
    return raw ? { ...initial(), ...(JSON.parse(raw) as Partial<Phase8Data>) } : initial();
  } catch {
    return initial();
  }
}

export function writePhase8(data: Phase8Data) {
  try {
    window.sessionStorage.setItem(PHASE8_KEY, JSON.stringify(data));
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
}

/** Adds one notification per recipient. An existing ID is never added twice. */
export function addNotice(data: Phase8Data, notice: Omit<Notice, "at">) {
  if (data.notices.some((item) => item.id === notice.id)) return;
  data.notices.unshift({ ...notice, at: nowInstant() });
}

/** Notices for one person; admins also receive everything sent to "admin". */
export function noticesFor(data: Phase8Data, recipient: { employeeId?: string; admin: boolean }): Notice[] {
  return data.notices.filter((notice) =>
    recipient.admin ? notice.to === "admin" : notice.to === recipient.employeeId,
  );
}
