import { mockAdapter } from "./mock/mock-adapter";
import type { ApiClient } from "./types";

const mode = process.env.NEXT_PUBLIC_API_MODE ?? "mock";

if (mode !== "mock") {
  // The Laravel adapter is not built yet (frontend-only phases).
  throw new Error(`NEXT_PUBLIC_API_MODE="${mode}" is not available yet. Use "mock".`);
}

export const api: ApiClient = mockAdapter;
