import { nowInstant } from "@/lib/clock";
import { t } from "@/lib/i18n";
import { meetingError } from "@/lib/logic/meetings";
import { dhakaInstant } from "@/lib/logic/time";
import { dateRangeSchema, meetingSchema } from "@/lib/schemas/meetings";
import type { DateRange, MeetingEntry, MeetingInput } from "../phase8-types";
import { ApiError } from "../types";
import { workWithHistory } from "./admin-c-store";
import { readPhase8, writePhase8 } from "./phase8-store";
import { readPeople } from "./store";

const invalid = (message = t("work.invalid")) => new ApiError(message, 422, "validation");

/** One employee's meetings in a date range, earliest first. */
export function listMeetings(employeeId: string, range: DateRange): MeetingEntry[] {
  if (!dateRangeSchema.safeParse(range).success) throw invalid();
  return readPhase8()
    .meetings.filter(
      (meeting) =>
        meeting.employeeId === employeeId && meeting.date >= range.from && meeting.date <= range.to,
    )
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}

/** Dates whose daily report is already submitted: their meetings are locked. */
function lockedDates(employeeId: string): string[] {
  return readPhase8()
    .dailyReports.filter((report) => report.employeeId === employeeId && report.status === "submitted")
    .map((report) => report.date);
}

export function saveMeeting(employeeId: string, input: MeetingInput): MeetingEntry {
  const parsed = meetingSchema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message);
  const value = parsed.data;
  const employee = readPeople().employees.find((item) => item.id === employeeId);
  if (!employee) throw invalid();

  const data = readPhase8();
  // Someone else's meeting ID answers exactly like one that does not exist.
  const existing = value.id
    ? data.meetings.find((meeting) => meeting.id === value.id && meeting.employeeId === employeeId)
    : undefined;
  if (value.id && !existing) throw new ApiError(t("phase8.meetings.notFound"), 404, "not_found");

  const locked = lockedDates(employeeId);
  if (locked.includes(value.date) || (existing && locked.includes(existing.date))) {
    throw new ApiError(t("phase8.meetings.locked"), 409, "conflict");
  }

  const now = nowInstant();
  const record = workWithHistory().attendance.find(
    (item) => item.employeeId === employeeId && item.date === value.date && item.status !== "leave",
  );
  const error = meetingError({ ...value, record, joiningDate: employee.joiningDate, now });
  if (error) throw invalid(t(`phase8.meetings.error.${error}`));

  const saved: MeetingEntry = {
    id: existing?.id ?? crypto.randomUUID(),
    employeeId,
    date: value.date,
    title: value.title,
    startAt: dhakaInstant(value.date, value.startTime),
    endAt: dhakaInstant(value.date, value.endTime),
    note: value.note || undefined,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  data.meetings = existing
    ? data.meetings.map((meeting) => (meeting.id === saved.id ? saved : meeting))
    : [...data.meetings, saved];
  writePhase8(data);
  return structuredClone(saved);
}
