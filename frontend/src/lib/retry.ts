import { ApiError } from "@/lib/api/types";

/** Gaps (ms) before each retry of a start-up check. */
export const STARTUP_RETRY_DELAYS = [700, 1500, 3000];

/** True for a dropped connection or a server error (a restart or a slow start), not for 401/403/404. */
export function isTemporaryFailure(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500;
  return true;
}

/**
 * Runs `task`; when it fails for a temporary reason it waits and tries again. Used for the
 * one-time checks a page makes when it opens (image support, voice), so a server that is
 * restarting for a moment does not leave the page without them until the next reload.
 */
export async function withRetry<T>(
  task: () => Promise<T>,
  delays: number[] = STARTUP_RETRY_DELAYS,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= delays.length || !isTemporaryFailure(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}
