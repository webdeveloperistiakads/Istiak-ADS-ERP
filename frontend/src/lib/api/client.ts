import { httpAdapter } from "./http/http-adapter";
import { mockAdapter } from "./mock/mock-adapter";
import type { ApiClient } from "./types";

/** "mock" (default, browser-only demo data) or "http" (the Django API under /api/v1). */
export const apiMode = process.env.NEXT_PUBLIC_API_MODE ?? "mock";

if (apiMode !== "mock" && apiMode !== "http") {
  throw new Error(`NEXT_PUBLIC_API_MODE="${apiMode}" is not supported. Use "mock" or "http".`);
}

export const api: ApiClient = apiMode === "http" ? httpAdapter : mockAdapter;
