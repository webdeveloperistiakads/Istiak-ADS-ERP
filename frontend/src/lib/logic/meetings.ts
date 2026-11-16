import type { BreakEntry, ISOInstant, MeetingEntry } from "@/lib/api/phase8-types";
import type { AttendanceRecord, DateString, TimeString } from "@/types";
import {
  attendanceInterval,
  breakInterval,
  dhakaDate,
  dhakaInstant,
  type Interval,
  meetingInterval,
  overlaps,
  unionSeconds,
} from "./time";

export type MeetingError =
  "endBeforeStart" | "future" | "beforeJoining" | "noAttendance" | "outsideAttendance";

interface MeetingCheck {
  date: DateString;
  startTime: TimeString;
  endTime: TimeString;
  /** The employee's attendance record for `date`, if any. */
  record?: AttendanceRecord;
  joiningDate?: DateString;
  now: ISOInstant;
}

/** Why a meeting cannot be saved, or null when it can. */
export function meetingError(check: MeetingCheck): MeetingError | null {
  if (check.endTime <= check.startTime) return "endBeforeStart";
  const start = Date.parse(dhakaInstant(check.date, check.startTime));
  const end = Date.parse(dhakaInstant(check.date, check.endTime));
  if (check.date > dhakaDate(check.now) || end > Date.parse(check.now)) return "future";
  if (check.joiningDate && check.date < check.joiningDate) return "beforeJoining";

  // Leave and Off days have no attendance interval, so nothing can be logged on them.
  const office = attendanceInterval(check.record, check.now);
  if (!office) return "noAttendance";
  return start >= office[0] && end <= office[1] ? null : "outsideAttendance";
}

/** Other meetings of the same person that share time with the given one. */
export function overlappingMeetings(
  meetings: MeetingEntry[],
  candidate: { id?: string; date: DateString; startTime: TimeString; endTime: TimeString },
): MeetingEntry[] {
  const interval: Interval = [
    Date.parse(dhakaInstant(candidate.date, candidate.startTime)),
    Date.parse(dhakaInstant(candidate.date, candidate.endTime)),
  ];
  if (interval[1] <= interval[0]) return [];
  return meetings.filter(
    (meeting) => meeting.id !== candidate.id && overlaps(meetingInterval(meeting), interval),
  );
}

/** True when the meeting shares time with one of the person's breaks. */
export function overlapsBreak(
  breaks: BreakEntry[],
  candidate: { date: DateString; startTime: TimeString; endTime: TimeString },
  now: ISOInstant,
): boolean {
  const interval: Interval = [
    Date.parse(dhakaInstant(candidate.date, candidate.startTime)),
    Date.parse(dhakaInstant(candidate.date, candidate.endTime)),
  ];
  return breaks.some((entry) => overlaps(breakInterval(entry, now), interval));
}

/** Meeting time on one or more days, counting overlapping meetings once. */
export function meetingSeconds(meetings: MeetingEntry[]): number {
  return unionSeconds(meetings.map(meetingInterval));
}

export function meetingsOn(meetings: MeetingEntry[], date: DateString): MeetingEntry[] {
  return meetings
    .filter((meeting) => meeting.date === date)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}
