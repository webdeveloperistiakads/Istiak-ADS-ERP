import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetingEntry } from "../phase8-types";
import { meetingError, meetingSeconds, overlappingMeetings } from "@/lib/logic/meetings";
import { dhakaDate, dhakaInstant, dhakaTime, timeTotals, unionSeconds } from "@/lib/logic/time";
import type { AttendanceRecord } from "@/types";
import { mockAdapter as api } from "./mock-adapter";
import { readPhase8, writePhase8 } from "./phase8-store";
import {
  expectAdminOnly,
  expectEmployeeOnly,
  expectStatus,
  OTHER,
  RAHIM,
  signIn,
  stubSession,
} from "./test-helpers";

const NOW = "2026-11-10T05:30:00.000Z"; // 11:30 AM in Dhaka
const today: AttendanceRecord = {
  employeeId: RAHIM,
  date: "2026-11-10",
  checkIn: "09:52",
  status: "on_time",
};
const past: AttendanceRecord = {
  employeeId: RAHIM,
  date: "2026-11-09",
  checkIn: "10:12",
  checkOut: "19:05",
  status: "late",
};

function meeting(date: string, start: string, end: string, id = `${date}-${start}`): MeetingEntry {
  const startAt = dhakaInstant(date, start);
  return {
    id,
    employeeId: RAHIM,
    date,
    title: id,
    startAt,
    endAt: dhakaInstant(date, end),
    createdAt: startAt,
    updatedAt: startAt,
  };
}

beforeEach(() => {
  stubSession();
});
afterEach(() => vi.unstubAllGlobals());

describe("Dhaka time helpers", () => {
  it("converts between wall-clock time and UTC instants", () => {
    expect(dhakaInstant("2026-11-10", "11:30")).toBe(NOW);
    expect(dhakaDate("2026-11-09T19:00:00.000Z")).toBe("2026-11-10");
    expect(dhakaTime(NOW)).toBe("11:30");
  });

  it("counts overlapping intervals once", () => {
    expect(
      unionSeconds([
        [0, 60_000],
        [30_000, 90_000],
        [200_000, 260_000],
      ]),
    ).toBe(150);
    expect(unionSeconds([])).toBe(0);
  });
});

describe("meeting validation", () => {
  const check = (date: string, startTime: string, endTime: string, record?: AttendanceRecord) =>
    meetingError({ date, startTime, endTime, record, joiningDate: "2025-01-12", now: NOW });

  it("requires the end to be after the start", () => {
    expect(check("2026-11-09", "11:00", "11:00", past)).toBe("endBeforeStart");
    expect(check("2026-11-09", "12:00", "11:00", past)).toBe("endBeforeStart");
    expect(check("2026-11-09", "11:00", "11:01", past)).toBeNull();
  });

  it("refuses the future, pre-joining days and days without attendance", () => {
    expect(check("2026-11-11", "10:00", "10:30")).toBe("future");
    expect(check("2026-11-10", "11:00", "11:31", today)).toBe("future");
    expect(check("2025-01-05", "10:00", "10:30", past)).toBe("beforeJoining");
    expect(check("2026-11-08", "10:00", "10:30")).toBe("noAttendance");
    expect(
      check("2026-11-06", "10:00", "10:30", { employeeId: RAHIM, date: "2026-11-06", status: "weekly_off" }),
    ).toBe("noAttendance");
  });

  it("keeps the meeting inside check-in and check-out; today may end at the current time", () => {
    expect(check("2026-11-10", "09:52", "11:30", today)).toBeNull();
    expect(check("2026-11-10", "09:30", "10:00", today)).toBe("outsideAttendance");
    expect(check("2026-11-09", "18:30", "19:05", past)).toBeNull();
    expect(check("2026-11-09", "18:30", "19:06", past)).toBe("outsideAttendance");
    const noCheckout = { ...past, checkOut: undefined };
    expect(check("2026-11-09", "11:00", "11:30", noCheckout)).toBe("noAttendance");
  });
});

describe("meeting overlap", () => {
  const existing = [
    meeting("2026-11-09", "11:00", "11:45", "A"),
    meeting("2026-11-09", "15:00", "15:30", "B"),
  ];

  it("finds meetings that share time, but not ones that only touch", () => {
    const found = overlappingMeetings(existing, { date: "2026-11-09", startTime: "11:30", endTime: "12:00" });
    expect(found.map((item) => item.id)).toEqual(["A"]);
    expect(
      overlappingMeetings(existing, { date: "2026-11-09", startTime: "11:45", endTime: "12:00" }),
    ).toEqual([]);
    expect(
      overlappingMeetings(existing, { date: "2026-11-10", startTime: "11:00", endTime: "11:45" }),
    ).toEqual([]);
  });

  it("ignores the meeting being edited", () => {
    const found = overlappingMeetings(existing, {
      id: "A",
      date: "2026-11-09",
      startTime: "11:00",
      endTime: "11:45",
    });
    expect(found).toEqual([]);
  });

  it("never counts meeting time twice or adds it to working time", () => {
    const meetings = [
      meeting("2026-11-09", "11:00", "12:00", "A"),
      meeting("2026-11-09", "11:30", "12:30", "B"),
    ];
    expect(meetingSeconds(meetings)).toBe(90 * 60);
    const totals = timeTotals({ date: "2026-11-09", record: past, breaks: [], meetings, now: NOW });
    expect(totals.meetingSeconds).toBe(90 * 60);
    // 10:12 → 19:05 is 8h 53m, with or without meetings.
    expect(totals.workingSeconds).toBe((8 * 60 + 53) * 60);
    expect(totals.grossSeconds).toBe(totals.workingSeconds);
  });
});

describe("meetings API", () => {
  const range = { from: "2026-11-01", to: "2026-11-10" };
  const input = {
    date: "2026-11-10",
    title: "  Client call  ",
    startTime: "10:45",
    endTime: "11:15",
    note: " ",
  };

  it("checks access on every method", async () => {
    await expectEmployeeOnly([() => api.meetings.mine(range), () => api.meetings.save(input)]);
    await expectAdminOnly([() => api.meetings.list({ ...range, employeeId: RAHIM })]);
  });

  it("returns only the caller's own meetings", async () => {
    await signIn("employee");
    const mine = await api.meetings.mine(range);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((item) => item.employeeId === RAHIM)).toBe(true);
    await expectStatus(() => api.meetings.mine({ from: "2026-11-10", to: "2026-11-01" }), 422);
  });

  it("saves a trimmed meeting for the session owner", async () => {
    await signIn("employee");
    const spoofed = { ...input, employeeId: OTHER } as typeof input;
    const saved = await api.meetings.save(spoofed);
    expect(saved).toMatchObject({
      employeeId: RAHIM,
      title: "Client call",
      date: "2026-11-10",
      startAt: "2026-11-10T04:45:00.000Z",
      endAt: "2026-11-10T05:15:00.000Z",
    });
    expect(saved.note).toBeUndefined();
    const edited = await api.meetings.save({
      ...input,
      id: saved.id,
      title: "Client call (moved)",
      endTime: "11:20",
    });
    expect(edited).toMatchObject({ id: saved.id, title: "Client call (moved)", createdAt: saved.createdAt });
    expect(
      (await api.meetings.mine({ from: "2026-11-10", to: "2026-11-10" })).filter(
        (item) => item.id === saved.id,
      ),
    ).toHaveLength(1);
  });

  it("rejects invalid times, missing attendance and other people's meetings", async () => {
    await signIn("employee");
    await expectStatus(() => api.meetings.save({ ...input, endTime: "10:45" }), 422);
    await expectStatus(() => api.meetings.save({ ...input, endTime: "11:45" }), 422);
    await expectStatus(() => api.meetings.save({ ...input, title: " " }), 422);
    // 8 Nov is an approved Paid Leave day for Rahim.
    await expectStatus(() => api.meetings.save({ ...input, date: "2026-11-08" }), 422);
    const foreign = readPhase8().meetings.find((item) => item.employeeId === OTHER)!;
    await expectStatus(() => api.meetings.save({ ...input, id: foreign.id }), 404);
    await expectStatus(() => api.meetings.save({ ...input, id: "missing" }), 404);
  });

  it("locks meetings once that day's report is submitted", async () => {
    const data = readPhase8();
    data.dailyReports.push({
      id: "R-T",
      kind: "daily",
      employeeId: RAHIM,
      date: "2026-11-08",
      nameSnapshot: "",
      usernameSnapshot: "",
      roleSnapshot: "",
      done: [],
      upcoming: [],
      dayNote: "",
      status: "submitted",
      sourceVersion: "1",
      time: {
        meetings: [],
        breaks: [],
        grossSeconds: 0,
        breakSeconds: 0,
        workingSeconds: 0,
        meetingSeconds: 0,
        approvedOvertimeSeconds: 0,
      },
    });
    writePhase8(data);
    await signIn("employee");
    await expectStatus(
      () => api.meetings.save({ ...input, date: "2026-11-09", startTime: "12:00", endTime: "12:30" }),
      409,
    );
    const existing = (await api.meetings.mine({ from: "2026-11-09", to: "2026-11-09" }))[0];
    await expectStatus(() => api.meetings.save({ ...input, id: existing.id, date: "2026-11-10" }), 409);
  });

  it("lets the admin read one employee's meetings, and 404s an unknown employee", async () => {
    await signIn("admin");
    const list = await api.meetings.list({ ...range, employeeId: RAHIM });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((item) => item.employeeId === RAHIM)).toBe(true);
    await expectStatus(() => api.meetings.list({ ...range, employeeId: "IA-0000" }), 404);
  });
});
