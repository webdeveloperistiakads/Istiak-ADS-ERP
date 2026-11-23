import { describe, expect, it } from "vitest";
import { formatDisplayDate, formatShortDate, formatDayMonth, formatTime } from "./format";

it("shows unavailable sync time without undefined clock fields", () => {
  expect(formatTime("")).toBe("\u2014");
  expect(formatTime("bad")).toBe("\u2014");
  expect(formatTime("19:05")).toBe("7:05 PM");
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
