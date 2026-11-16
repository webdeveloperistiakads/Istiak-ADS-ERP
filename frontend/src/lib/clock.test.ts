import { describe, expect, it } from "vitest";
import { coherentSyncTime, dayPeriod, MOCK_NOW_TIME, MOCK_SYNC_TIME, nowTime } from "./clock";

describe("mock sync clock coherence", () => {
  it("uses the shared local time for greeting boundaries", () => {
    expect(dayPeriod()).toBe("morning");
    expect(dayPeriod("11:59")).toBe("morning");
    expect(dayPeriod("12:00")).toBe("afternoon");
    expect(dayPeriod("16:59")).toBe("afternoon");
    expect(dayPeriod("17:00")).toBe("evening");
    expect(dayPeriod("23:59")).toBe("evening");
  });
  it("keeps the initial sync before now and a requested sync at now", () => {
    expect(MOCK_SYNC_TIME < MOCK_NOW_TIME).toBe(true);
    expect(nowTime()).toBe(MOCK_NOW_TIME);
    expect(coherentSyncTime(nowTime())).toBe(MOCK_NOW_TIME);
  });
  it("preserves past syncs and repairs only invalid or future same-day mock values", () => {
    expect(coherentSyncTime("10:43")).toBe("10:43");
    expect(coherentSyncTime("17:20")).toBe(MOCK_SYNC_TIME);
    expect(coherentSyncTime("25:99")).toBe(MOCK_SYNC_TIME);
  });
});
