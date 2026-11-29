import { httpAdapter } from "./http/http-adapter";
import { lazyClient } from "./lazy-client";
import { apiMode } from "./mode";
import type { ApiClient } from "./types";

export { apiMode };
// The NODE_ENV test lets the production build drop the mock data from the bundle.
export const api: ApiClient =
  process.env.NODE_ENV === "production" || apiMode === "http"
    ? httpAdapter
    : lazyClient(async () => (await import("./mock/mock-adapter")).mockAdapter);
