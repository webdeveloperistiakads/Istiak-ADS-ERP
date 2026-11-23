import { parseDate } from "@/lib/format";
import { apiMode } from "@/lib/api/mode";

/**
 * "Today" for the UI. In mock mode the whole dataset is frozen at the design's
 * date (Tue 10 Nov 2026) so screens match the PDF; live mode uses the real clock.
 */
// Legacy screen aliases must also follow the live clock when using HTTP.
export const MOCK_TODAY = apiMode === "mock" ? "2026-11-10"
  : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/** The current month for mock payroll and records. */
export const MOCK_MONTH = MOCK_TODAY.slice(0, 7);

/** The standard sync time for scanner and system events in mock mode. */
export const MOCK_SYNC_TIME = "11:20";

/** Default fallback date for employee password change history in mock mode. */
export const MOCK_PASSWORD_CHANGED_FALLBACK = "2026-08-10";

const isMockMode = apiMode === "mock";

/**
 * Mock time of day for the employee screens. The design's employee pages were
 * drawn at 11:30 AM ("Worked so far 1h 38m" after a 9:52 AM check-in).
 */
export const MOCK_NOW_TIME = "11:30";

/** Current local time as `HH:mm`. */
export function nowTime(): string {
  if (isMockMode) return MOCK_NOW_TIME;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date());
}

/** Greeting period from the same local clock used by attendance and sync. */
export function dayPeriod(time = nowTime()): "morning" | "afternoon" | "evening" {
  const hour = Number(time.slice(0, 2));
  return hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
}

/** Old mock sessions displayed a future same-day sync; retain every valid past value. */
export function coherentSyncTime(value: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return MOCK_SYNC_TIME;
  return isMockMode && value > nowTime() ? MOCK_SYNC_TIME : value;
}

export function today(): Date {
  return isMockMode ? parseDate(MOCK_TODAY) : new Date();
}

/** The instant the mock dataset is frozen at: 11:30 AM in Dhaka on the mock date. */
const MOCK_NOW_INSTANT = new Date(`${MOCK_TODAY}T${MOCK_NOW_TIME}:00+06:00`).toISOString();

/** The current moment as a UTC ISO instant, e.g. "2026-11-10T05:30:00.000Z". */
export function nowInstant(): string {
  return isMockMode ? MOCK_NOW_INSTANT : new Date().toISOString();
}

const CLOCK_ANCHOR_KEY = "ia.mock.clock.v1";

/** Real milliseconds since this tab first asked for the live clock. */
function elapsedSinceAnchor(): number {
  if (typeof window === "undefined") return 0;
  try {
    const saved = Number(window.sessionStorage.getItem(CLOCK_ANCHOR_KEY));
    if (saved > 0) return Math.max(0, Date.now() - saved);
    window.sessionStorage.setItem(CLOCK_ANCHOR_KEY, String(Date.now()));
  } catch {
    // Without storage the live clock simply stays at the mock instant.
  }
  return 0;
}

/**
 * A clock that moves, for things that measure time (the break timer). In mock
 * mode it is the frozen mock instant plus the real time that has passed in
 * this tab; the anchor is kept in sessionStorage so a refresh never rewinds a
 * running break. Everything else uses the fixed `nowInstant()`.
 */
export function liveInstant(): string {
  if (!isMockMode) return new Date().toISOString();
  return new Date(Date.parse(MOCK_NOW_INSTANT) + elapsedSinceAnchor()).toISOString();
}

/** Today's calendar date in Asia/Dhaka as `YYYY-MM-DD`. */
export function todayDate(): string {
  if (isMockMode) return MOCK_TODAY;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
}
