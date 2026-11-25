import { describe, expect, it } from "vitest";
import { formatDisplayDate, formatShortDate, formatDayMonth, formatTime, formatPunchTime } from "./format";

it("shows unavailable sync time without undefined clock fields", () => {
  expect(formatTime("")).toBe("\u2014");
  expect(formatTime("bad")).toBe("\u2014");
  expect(formatTime("19:05")).toBe("7:05 PM");
});

describe("punch time formatting", () => {
  it("formats punch times for today, yesterday, and specific dates", () => {
    expect(formatPunchTime("")).toBe("—");
    expect(formatPunchTime(null)).toBe("—");
    expect(formatPunchTime("invalid-date")).toBe("—");

    // Test a specific historical date (e.g. 2026-11-20 at 10:07 UTC -> 16:07 / 4:07 PM Asia/Dhaka)
    expect(formatPunchTime("2026-11-20T10:07:00Z")).toBe("20 Nov, 4:07 PM");

    // formatTime should also delegate ISO strings to formatPunchTime
    expect(formatTime("2026-11-20T10:07:00Z")).toBe("20 Nov, 4:07 PM");
  });
});

describe("compact Dhaka date labels", () => {
  it("formats PDF-style day and weekday labels", () => {
    expect(formatDisplayDate("2026-11-02")).toBe("2 Nov");
    expect(formatShortDate("2026-11-09")).toBe("Mon 9 Nov");
    expect(formatDayMonth("2026-09-02")).toBe("2 Sep");
  });
  it("formats timestamps in Dhaka rather than the browser zone", () => {
    expect(formatDisplayDate("2026-11-09T04:12:00.000Z", "timestamp")).toBe("9 Nov · 10:12 AM");
    expect(formatDisplayDate("2026-12-31T18:12:00.000Z", "timestamp")).toBe("1 Jan · 12:12 AM");
  });
  it("handles leap days and invalid display values", () => {
    expect(formatDisplayDate("2028-02-29", "weekday")).toBe("Tue 29 Feb");
    expect(formatDisplayDate("not-a-date")).toBe("—");
  });
});
