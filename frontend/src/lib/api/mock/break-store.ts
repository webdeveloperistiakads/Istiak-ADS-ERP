import { liveInstant } from "@/lib/clock";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { dhakaDate, dhakaTime, meetingInterval, reminderDue } from "@/lib/logic/time";
import { dateRangeSchema } from "@/lib/schemas/meetings";
import type { BreakEntry, DateRange } from "../phase8-types";
import { ApiError } from "../types";
import { workWithHistory } from "./admin-c-store";
import { addNotice, type Phase8Data, readPhase8, writePhase8 } from "./phase8-store";
import { readPeople } from "./store";

const invalid = (message = t("work.invalid")) => new ApiError(message, 422, "validation");
const missing = () => new ApiError(t("phase8.lunch.notFound"), 404, "not_found");
const MAX_REASON = 500;

/**
 * Sends the one-hour reminder for every running break that is due: one
 * notification to the employee and one to the admins, once per break.
 * Runs whenever breaks are read, because the mock has no scheduler.
 */
function remind(data: Phase8Data, now: string): boolean {
  let changed = false;
  for (const entry of data.breaks) {
    if (!reminderDue(entry, now)) continue;
    entry.remindedAt = now;
    entry.version += 1;
    const startedAt = formatTime(dhakaTime(entry.startedAt));
    const name =
      readPeople().employees.find((item) => item.id === entry.employeeId)?.fullName ?? entry.employeeId;
    addNotice(data, {
      id: `break-reminder:${entry.id}`,
      to: entry.employeeId,
      title: t("phase8.lunch.notice.reminder"),
      body: t("phase8.lunch.notice.reminderBody", { time: startedAt }),
    });
    addNotice(data, {
      id: `break-flag:${entry.id}`,
      to: "admin",
      title: t("phase8.lunch.notice.adminReminder", { name }),
      body: t("phase8.lunch.notice.reminderBody", { time: startedAt }),
    });
    changed = true;
  }
  return changed;
}

/** Reads the store with due reminders already sent and saved. */
function readWithReminders(): Phase8Data {
  const data = readPhase8();
  if (remind(data, liveInstant())) writePhase8(data);
  return data;
}

export function activeBreak(employeeId: string): BreakEntry | null {
  const entry = readWithReminders().breaks.find((item) => item.employeeId === employeeId && !item.endedAt);
  return entry ? structuredClone(entry) : null;
}

/** Breaks that started on a Dhaka date inside the range, earliest first. */
export function listBreaks(range: DateRange, employeeId?: string): BreakEntry[] {
  if (!dateRangeSchema.safeParse(range).success) throw invalid();
  return readWithReminders()
    .breaks.filter((entry) => !employeeId || entry.employeeId === employeeId)
    .filter((entry) => {
      const date = dhakaDate(entry.startedAt);
      return date >= range.from && date <= range.to;
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function listActiveBreaks(): BreakEntry[] {
  return readWithReminders()
    .breaks.filter((entry) => !entry.endedAt)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function startBreak(employeeId: string): BreakEntry {
  const data = readPhase8();
  const now = liveInstant();
  if (data.breaks.some((entry) => entry.employeeId === employeeId && !entry.endedAt)) {
    throw new ApiError(t("phase8.lunch.error.active"), 409, "conflict");
  }
  const today = dhakaDate(now);
  const record = workWithHistory().attendance.find(
    (item) => item.employeeId === employeeId && item.date === today,
  );
  if (record?.status === "leave") throw invalid(t("phase8.lunch.error.onLeave"));
  if (!record?.checkIn) throw invalid(t("phase8.lunch.error.notCheckedIn"));
  if (record.checkOut) throw invalid(t("phase8.lunch.error.checkedOut"));

  const nowMs = Date.parse(now);
  const inMeeting = data.meetings.some((meeting) => {
    const [start, end] = meetingInterval(meeting);
    return meeting.employeeId === employeeId && start <= nowMs && nowMs < end;
  });
  if (inMeeting) throw invalid(t("phase8.lunch.error.inMeeting"));

  // The start is saved before the screen locks, so a refresh restores the timer.
  const entry: BreakEntry = { id: crypto.randomUUID(), employeeId, startedAt: now, version: 1 };
  data.breaks.push(entry);
  writePhase8(data);
  return structuredClone(entry);
}

/** The employee stops their own break. A repeated stop returns the saved end. */
export function stopBreak(employeeId: string, id: string): BreakEntry {
  const data = readPhase8();
  const entry = data.breaks.find((item) => item.id === id && item.employeeId === employeeId);
  if (!entry) throw missing();
  if (entry.endedAt) return structuredClone(entry);
  const now = liveInstant();
  // A clock that went backwards must never produce a negative break.
  entry.endedAt = now < entry.startedAt ? entry.startedAt : now;
  entry.version += 1;
  writePhase8(data);
  return structuredClone(entry);
}

/** The admin ends someone's break now, with a reason the employee can read. */
export function endBreak(id: string, input: { reason: string }, adminUsername: string): BreakEntry {
  const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!reason || reason.length > MAX_REASON) throw invalid(t("phase8.lunch.reasonRequired"));
  const data = readPhase8();
  const entry = data.breaks.find((item) => item.id === id);
  if (!entry) throw missing();
  if (entry.endedAt) return structuredClone(entry);
  const now = liveInstant();
  entry.endedAt = now < entry.startedAt ? entry.startedAt : now;
  entry.endedBy = adminUsername;
  entry.endReason = reason;
  entry.version += 1;
  addNotice(data, {
    id: `break-ended:${entry.id}`,
    to: entry.employeeId,
    title: t("phase8.lunch.notice.ended"),
    body: reason,
  });
  writePhase8(data);
  return structuredClone(entry);
}
