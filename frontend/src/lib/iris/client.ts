import { apiMode } from "@/lib/api/client";
import { HttpIrisClient } from "./http-client";
import { MockIrisClient } from "./mock-client";
import type { IrisClient } from "./types";

/** Istiak AI follows the app-wide API mode; it never mixes mock chats with live data. */
// The NODE_ENV test lets the production build drop the mock data from the bundle.
export const irisClient: IrisClient =
  process.env.NODE_ENV === "production" || apiMode === "http" ? new HttpIrisClient() : new MockIrisClient();
