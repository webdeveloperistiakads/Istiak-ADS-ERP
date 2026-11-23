import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetModules(); });

it("uses the live Dhaka day and month in HTTP task, overtime and salary screens", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-31T19:00:00Z"));
  const clock = await import("./clock");
  expect(clock.MOCK_TODAY).toBe("2027-01-01");
  expect(clock.MOCK_MONTH).toBe("2027-01");
  expect(clock.todayDate()).toBe("2027-01-01");
});
