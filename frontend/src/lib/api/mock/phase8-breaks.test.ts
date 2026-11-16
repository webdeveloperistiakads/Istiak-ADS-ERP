import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BreakEntry, MeetingEntry } from "../phase8-types";
import { liveInstant } from "@/lib/clock";
import {
  breakSeconds,
  breakSecondsOnDate,
  dhakaInstant,
  formatClock,
  isOverLimit,
  reminderDue,
  timeTotals,
} from "@/lib/logic/time";
import type { AttendanceRecord } from "@/types";
import { mockAdapter as api } from "./mock-adapter";
import { readPhase8, writePhase8 } from "./phase8-store";
import {
  expectAdminOnly,
  expectEmployeeOnly,
  expectStatus,
  RAHIM,
  signIn,
  stubSession,
} from "./test-helpers";

const range = { from: "2026-11-10", to: "2026-11-10" };
const at = (time: string, date = "2026-11-10") => dhakaInstant(date, time);

function entry(start: string, end?: string, patch: Partial<BreakEntry> = {}): BreakEntry {
  return { id: `b-${start}`, employeeId: RAHIM, startedAt: start, endedAt: end, version: 1, ...patch };
}

/** Moves the live mock clock forward by controlling the real clock it is anchored to. */
let realNow = 0;
function advance(seconds: number) {
  realNow += seconds * 1000;
}

beforeEach(() => {
  stubSession();
  realNow = Date.parse("2030-01-01T00:00:00.000Z");
  vi.spyOn(Date, "now").mockImplementation(() => realNow);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("break maths", () => {
  const record: AttendanceRecord = {
    employeeId: RAHIM,
    date: "2026-11-09",
    checkIn: "10:00",
    checkOut: "19:00",
    status: "on_time",
  };
  const now = at("11:30");

  it("measures elapsed time from timestamps and never goes negative", () => {
    expect(breakSeconds(entry(at("11:00")), at("11:30"))).toBe(1800);
    expect(breakSeconds(entry(at("11:00"), at("11:20")), at("11:30"))).toBe(1200);
    // A clock that jumped backwards.
    expect(breakSeconds(entry(at("11:00")), at("10:50"))).toBe(0);
    expect(formatClock(3725)).toBe("01:02:05");
    expect(formatClock(-5)).toBe("00:00:00");
  });

  it("subtracts break time from working time once, however the breaks overlap", () => {
    const breaks = [
      entry(at("13:00", "2026-11-09"), at("13:40", "2026-11-09")),
      entry(at("13:30", "2026-11-09"), at("14:00", "2026-11-09")),
      entry(at("17:00", "2026-11-09"), at("17:15", "2026-11-09")),
    ];
    const totals = timeTotals({ date: "2026-11-09", record, breaks, meetings: [], now });
    expect(totals.grossSeconds).toBe(9 * 3600);
    expect(totals.breakSeconds).toBe(75 * 60);
    expect(totals.workingSeconds).toBe(9 * 3600 - 75 * 60);
  });

  it("clips breaks to the attendance interval and keeps working time at zero or more", () => {
    const outside = [entry(at("09:30", "2026-11-09"), at("10:30", "2026-11-09"))];
    expect(timeTotals({ date: "2026-11-09", record, breaks: outside, meetings: [], now }).breakSeconds).toBe(
      1800,
    );
    const short: AttendanceRecord = { ...record, checkOut: "10:20" };
    const totals = timeTotals({ date: "2026-11-09", record: short, breaks: outside, meetings: [], now });
    expect(totals).toMatchObject({ grossSeconds: 1200, breakSeconds: 1200, workingSeconds: 0 });
  });

  it("uses the current time for today and invents nothing for a missing check-out", () => {
    const today: AttendanceRecord = {
      employeeId: RAHIM,
      date: "2026-11-10",
      checkIn: "09:52",
      status: "on_time",
    };
    const running = [entry(at("11:00"))];
    const totals = timeTotals({ date: "2026-11-10", record: today, breaks: running, meetings: [], now });
    expect(totals).toMatchObject({ grossSeconds: 98 * 60, breakSeconds: 30 * 60, workingSeconds: 68 * 60 });
    const noCheckout = { ...record, checkOut: undefined };
    expect(
      timeTotals({ date: "2026-11-09", record: noCheckout, breaks: [], meetings: [], now }).grossSeconds,
    ).toBe(0);
  });

  it("counts meetings inside working time once and caps approved overtime at 3 hours", () => {
    const meeting: MeetingEntry = {
      id: "m",
      employeeId: RAHIM,
      date: "2026-11-09",
      title: "Sync",
      createdAt: now,
      updatedAt: now,
      startAt: at("11:00", "2026-11-09"),
      endAt: at("12:00", "2026-11-09"),
    };
    const totals = timeTotals({
      date: "2026-11-09",
      record,
      breaks: [],
      meetings: [meeting, { ...meeting, id: "m2" }],
      approvedOvertimeMinutes: 240,
      now,
    });
    expect(totals.meetingSeconds).toBe(3600);
    expect(totals.workingSeconds).toBe(9 * 3600);
    expect(totals.approvedOvertimeSeconds).toBe(3 * 3600);
  });

  it("splits an overnight break by Dhaka date", () => {
    const overnight = [entry(at("23:30", "2026-11-09"), at("00:45", "2026-11-10"))];
    expect(breakSecondsOnDate(overnight, "2026-11-09", now)).toBe(30 * 60);
    expect(breakSecondsOnDate(overnight, "2026-11-10", now)).toBe(45 * 60);
    // The last day of a month into the next.
    const monthEnd = [entry(at("23:50", "2026-11-30"), at("00:10", "2026-12-01"))];
    expect(breakSecondsOnDate(monthEnd, "2026-11-30", now)).toBe(600);
    expect(breakSecondsOnDate(monthEnd, "2026-12-01", now)).toBe(600);
  });

  it("is due for a reminder at exactly one hour, once, and only while running", () => {
    const running = entry(at("10:00"));
    expect(reminderDue(running, at("10:59"))).toBe(false);
    expect(reminderDue(running, new Date(Date.parse(at("11:00")) - 1000).toISOString())).toBe(false);
    expect(reminderDue(running, at("11:00"))).toBe(true);
    expect(reminderDue({ ...running, remindedAt: at("11:00") }, at("11:30"))).toBe(false);
    expect(reminderDue(entry(at("10:00"), at("11:30")), at("11:30"))).toBe(false);
    expect(isOverLimit(running, at("11:00"))).toBe(true);
  });
});

describe("live clock", () => {
  it("starts at the mock instant, moves with real time and survives a reload", () => {
    expect(liveInstant()).toBe("2026-11-10T05:30:00.000Z");
    advance(90);
    expect(liveInstant()).toBe("2026-11-10T05:31:30.000Z");
    // A reload keeps sessionStorage, so the clock carries on instead of rewinding.
    advance(30);
    expect(liveInstant()).toBe("2026-11-10T05:32:00.000Z");
  });
});

describe("breaks API", () => {
  it("checks access on every method", async () => {
    await expectEmployeeOnly([
      () => api.breaks.mine(range),
      () => api.breaks.active(),
      () => api.breaks.start(),
      () => api.breaks.stop("B-0001"),
    ]);
    await expectAdminOnly([
      () => api.breaks.listActive(),
      () => api.breaks.list(range),
      () => api.breaks.end("B-0010", { reason: "Back to work" }),
    ]);
  });

  it("starts one break, restores it after a refresh, and stops it idempotently", async () => {
    await signIn("employee");
    expect(await api.breaks.active()).toBeNull();
    const started = await api.breaks.start();
    expect(started).toMatchObject({ employeeId: RAHIM, startedAt: "2026-11-10T05:30:00.000Z" });
    await expectStatus(() => api.breaks.start(), 409);

    // "Refresh": nothing but sessionStorage survives; the running break is read back.
    advance(600);
    const restored = await api.breaks.active();
    expect(restored).toMatchObject({ id: started.id, startedAt: started.startedAt });
    expect(breakSeconds(restored!, liveInstant())).toBe(600);

    const stopped = await api.breaks.stop(started.id);
    expect(stopped.endedAt).toBe("2026-11-10T05:40:00.000Z");
    advance(300);
    expect(await api.breaks.stop(started.id)).toEqual(stopped);
    expect(await api.breaks.active()).toBeNull();
    // A new break can start after the first one ended.
    await expect(api.breaks.start()).resolves.toBeDefined();
  });

  it("returns only the caller's breaks and hides other people's IDs", async () => {
    await signIn("employee");
    const mine = await api.breaks.mine({ from: "2026-11-01", to: "2026-11-10" });
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((item) => item.employeeId === RAHIM)).toBe(true);
    // B-0010 is another employee's running break.
    await expectStatus(() => api.breaks.stop("B-0010"), 404);
    await expectStatus(() => api.breaks.stop("missing"), 404);
  });

  it("refuses to start a break when checked out, on leave or in a meeting", async () => {
    await signIn("employee");
    const data = readPhase8();
    data.meetings.push({
      id: "now",
      employeeId: RAHIM,
      date: "2026-11-10",
      title: "Now",
      createdAt: at("11:00"),
      updatedAt: at("11:00"),
      startAt: at("11:15"),
      endAt: at("11:45"),
    });
    writePhase8(data);
    await expectStatus(() => api.breaks.start(), 422);
    advance(20 * 60);
    await expect(api.breaks.start()).resolves.toBeDefined();
  });

  it("sends the one-hour reminder once to the employee and once to the admin", async () => {
    await signIn("employee");
    const started = await api.breaks.start();
    const count = (id: string) => readPhase8().notices.filter((notice) => notice.id === id).length;

    advance(3599);
    await api.breaks.active();
    expect(count(`break-reminder:${started.id}`)).toBe(0);

    advance(1);
    const flagged = await api.breaks.active();
    expect(flagged?.remindedAt).toBe("2026-11-10T06:30:00.000Z");
    advance(900);
    await api.breaks.active();
    await api.breaks.mine(range);
    expect(count(`break-reminder:${started.id}`)).toBe(1);
    expect(count(`break-flag:${started.id}`)).toBe(1);
    expect((await api.shell.notifications()).some((item) => item.id === `break-reminder:${started.id}`)).toBe(
      true,
    );
    // No automatic stop at the hour.
    expect((await api.breaks.active())?.endedAt).toBeUndefined();
  });

  it("lets the admin see flagged breaks and end one with a required reason", async () => {
    await signIn("employee");
    const started = await api.breaks.start();
    advance(120);
    await signIn("admin");
    const active = await api.breaks.listActive();
    expect(active.map((item) => item.id)).toContain(started.id);
    // The seeded 10:20 break is over an hour old at 11:32.
    const seeded = active.find((item) => item.id === "B-0010")!;
    expect(seeded.remindedAt).toBeDefined();
    expect(isOverLimit(seeded, liveInstant())).toBe(true);

    await expectStatus(() => api.breaks.end(started.id, { reason: "  " }), 422);
    await expectStatus(() => api.breaks.end("missing", { reason: "Back to work" }), 404);
    const ended = await api.breaks.end(started.id, { reason: "  Client is waiting  " });
    expect(ended).toMatchObject({
      endedAt: "2026-11-10T05:32:00.000Z",
      endedBy: "sadia.karim",
      endReason: "Client is waiting",
    });
    advance(60);
    expect(await api.breaks.end(started.id, { reason: "Another reason" })).toEqual(ended);
    expect((await api.breaks.list(range)).some((item) => item.id === started.id)).toBe(true);

    // The employee is unlocked and told why.
    await signIn("employee");
    expect(await api.breaks.active()).toBeNull();
    expect((await api.shell.notifications()).some((item) => item.body === "Client is waiting")).toBe(true);
    expect(await api.breaks.stop(started.id)).toEqual(ended);
  });

  it("keeps the saved state when storage fails, so a failed stop is never shown as stopped", async () => {
    await signIn("employee");
    const started = await api.breaks.start();
    const storage = window.sessionStorage;
    const setItem = storage.setItem;
    storage.setItem = () => {
      throw new Error("quota");
    };
    await expectStatus(() => api.breaks.stop(started.id), 422);
    storage.setItem = setItem;
    expect((await api.breaks.active())?.id).toBe(started.id);
  });
});
