import { httpAdapter } from "./http/http-adapter";
import { lazyClient } from "./lazy-client";
import { apiMode } from "./mode";
import type { ApiClient } from "./types";

export { apiMode };
export const api: ApiClient =
  apiMode === "http"
    ? httpAdapter
    : lazyClient(async () => (await import("./mock/mock-adapter")).mockAdapter);
