import type {
  BreakEntry,
  ISOInstant,
  MeetingEntry,
  ReportTimeSnapshot,
  TimeTotals,
} from "@/lib/api/phase8-types";
import type { AttendanceRecord, DateString, TimeString } from "@/types";

/**
 * Shared working-time maths for the dashboards, reports and productivity:
 * working time = time in the office − break time. Meetings happen inside
 * working time, so they are counted once and never added or subtracted.
 * All wall-clock values are Asia/Dhaka (UTC+6, no daylight saving).
 */
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
export const BREAK_REMINDER_SECONDS = 60 * 60;
/** Overtime that can count toward a day, as the overtime rule caps it (3 hours). */
export const MAX_OVERTIME_SECONDS = 3 * 60 * 60;

export type Interval = [start: number, end: number];

/** "2026-11-10", "11:30" → "2026-11-10T05:30:00.000Z". */
export function dhakaInstant(date: DateString, time: TimeString): ISOInstant {
  return new Date(`${date}T${time}:00+06:00`).toISOString();
}

/** The Dhaka calendar date of an instant. */
export function dhakaDate(instant: ISOInstant): DateString {
  return new Date(Date.parse(instant) + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** The Dhaka wall-clock time of an instant as `HH:mm`. */
export function dhakaTime(instant: ISOInstant): TimeString {
  return new Date(Date.parse(instant) + DHAKA_OFFSET_MS).toISOString().slice(11, 16);
}

/** The first and last millisecond-boundaries of a Dhaka calendar day. */
export function dayInterval(date: DateString): Interval {
  const start = Date.parse(dhakaInstant(date, "00:00"));
  return [start, start + 24 * 60 * 60 * 1000];
}

/** Whole seconds between two instants; never negative, even if a clock went backwards. */
export function secondsBetween(from: ISOInstant, to: ISOInstant): number {
  return Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 1000));
}

/** Cuts an interval down to a window, or null when they do not touch. */
export function clip(interval: Interval, window: Interval): Interval | null {
  const start = Math.max(interval[0], window[0]);
  const end = Math.min(interval[1], window[1]);
  return end > start ? [start, end] : null;
}

/** Every interval cut down to a window; intervals outside it are dropped. */
export function clipAll(intervals: Interval[], window: Interval): Interval[] {
  const result: Interval[] = [];
  for (const interval of intervals) {
    const part = clip(interval, window);
    if (part) result.push(part);
  }
  return result;
}

/** Total seconds covered by the intervals, counting overlapping time once. */
export function unionSeconds(intervals: Interval[]): number {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let coveredUntil = -Infinity;
  for (const [start, end] of sorted) {
    const from = Math.max(start, coveredUntil);
    if (end > from) {
      total += end - from;
      coveredUntil = end;
    }
  }
  return Math.floor(total / 1000);
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a[0] < b[1] && b[0] < a[1];
}

/**
 * The time a person was in the office on one day. Today runs up to `now`.
 * A past day with no check-out has no known end, so no interval is invented.
 */
export function attendanceInterval(
  record: Pick<AttendanceRecord, "date" | "checkIn" | "checkOut"> | undefined,
  now: ISOInstant,
): Interval | null {
  if (!record?.checkIn) return null;
  const start = Date.parse(dhakaInstant(record.date, record.checkIn));
  const nowMs = Date.parse(now);
  const isToday = record.date === dhakaDate(now);
  const end = record.checkOut
    ? Date.parse(dhakaInstant(record.date, record.checkOut))
    : isToday
      ? nowMs
      : null;
  if (end === null || end <= start) return null;
  return [start, end];
}

/** A break as an interval; a break still running ends at `now`. */
export function breakInterval(entry: Pick<BreakEntry, "startedAt" | "endedAt">, now: ISOInstant): Interval {
  const start = Date.parse(entry.startedAt);
  const end = Date.parse(entry.endedAt ?? now);
  return [start, Math.max(start, end)];
}

export function meetingInterval(entry: Pick<MeetingEntry, "startAt" | "endAt">): Interval {
  return [Date.parse(entry.startAt), Date.parse(entry.endAt)];
}

/** How long a break has run: timestamp difference, never a tick count. */
export function breakSeconds(entry: Pick<BreakEntry, "startedAt" | "endedAt">, now: ISOInstant): number {
  return secondsBetween(entry.startedAt, entry.endedAt ?? now);
}

/** True once a running break reaches one hour and has not been reminded yet. */
export function reminderDue(entry: BreakEntry, now: ISOInstant): boolean {
  return !entry.endedAt && !entry.remindedAt && breakSeconds(entry, now) >= BREAK_REMINDER_SECONDS;
}

export function isOverLimit(entry: Pick<BreakEntry, "startedAt" | "endedAt">, now: ISOInstant): boolean {
  return breakSeconds(entry, now) >= BREAK_REMINDER_SECONDS;
}

/** Break seconds that fall on one Dhaka date (an overnight break is split at midnight). */
export function breakSecondsOnDate(breaks: BreakEntry[], date: DateString, now: ISOInstant): number {
  const day = dayInterval(date);
  return unionSeconds(
    clipAll(
      breaks.map((entry) => breakInterval(entry, now)),
      day,
    ),
  );
}

interface TotalsInput {
  date: DateString;
  record?: Pick<AttendanceRecord, "date" | "checkIn" | "checkOut">;
  /** One employee's breaks; other days are ignored. */
  breaks: BreakEntry[];
  /** One employee's meetings; other days are ignored. */
  meetings: MeetingEntry[];
  /** Minutes of overtime the admin approved for the day. */
  approvedOvertimeMinutes?: number;
  approvedOvertimeWindows?: Interval[];
  now: ISOInstant;
}

/** Gross, break, working, meeting and approved overtime time for one day. */
export function timeTotals(input: TotalsInput): TimeTotals {
  const office = attendanceInterval(input.record, input.now);
  if (!office) {
    return {
      grossSeconds: 0,
      breakSeconds: 0,
      workingSeconds: 0,
      meetingSeconds: 0,
      approvedOvertimeSeconds: 0,
    };
  }
  const grossSeconds = unionSeconds([office]);
  const breakParts = input.breaks.map((entry) => breakInterval(entry, input.now));
  const breakTotal = unionSeconds(clipAll(breakParts, office));
  const workingSeconds = Math.max(0, grossSeconds - breakTotal);
  const meetingParts = clipAll(input.meetings.map(meetingInterval), office);
  const approvedParts = clipAll(input.approvedOvertimeWindows ?? [], office);
  const overtimeBreaks = approvedParts.flatMap((part) => clipAll(breakParts, part));
  const overtimeSeconds = input.approvedOvertimeWindows
    ? Math.max(0, unionSeconds(approvedParts) - unionSeconds(overtimeBreaks))
    : (input.approvedOvertimeMinutes ?? 0) * 60;
  const overtime = Math.min(overtimeSeconds, MAX_OVERTIME_SECONDS, workingSeconds);
  return {
    grossSeconds,
    breakSeconds: breakTotal,
    workingSeconds,
    meetingSeconds: Math.min(
      Math.max(
        0,
        unionSeconds(meetingParts) - unionSeconds(meetingParts.flatMap((part) => clipAll(breakParts, part))),
      ),
      workingSeconds,
    ),
    approvedOvertimeSeconds: Math.max(0, overtime),
  };
}

/** A day's totals together with the meetings and breaks they were computed from. */
export function buildTimeSnapshot(input: TotalsInput): ReportTimeSnapshot {
  const meetings = input.meetings
    .filter((meeting) => meeting.date === input.date)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const breaks = input.breaks
    .filter((entry) => overlaps(breakInterval(entry, input.now), dayInterval(input.date)))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return { ...timeTotals({ ...input, meetings, breaks }), meetings, breaks };
}

/** 3725 → "01:02:05". */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const part = (value: number) => String(value).padStart(2, "0");
  return `${part(Math.floor(seconds / 3600))}:${part(Math.floor((seconds % 3600) / 60))}:${part(seconds % 60)}`;
}

/** Whole minutes of a duration in seconds, for "1h 05m" style labels. */
export function toMinutesRounded(seconds: number): number {
  return Math.floor(Math.max(0, seconds) / 60);
}
