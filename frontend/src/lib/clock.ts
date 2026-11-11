import { parseDate } from "@/lib/format";

/**
 * "Today" for the UI. In mock mode the whole dataset is frozen at the design's
 * date (Tue 10 Nov 2026) so screens match the PDF; live mode uses the real clock.
 */
export const MOCK_TODAY = "2026-11-10";

export const isMockMode = (process.env.NEXT_PUBLIC_API_MODE ?? "mock") === "mock";

export function today(): Date {
  return isMockMode ? parseDate(MOCK_TODAY) : new Date();
}
