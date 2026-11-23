import { apiMode } from "@/lib/api/client";
import { HttpIrisClient } from "./http-client";
import { MockIrisClient } from "./mock-client";
import type { IrisClient } from "./types";

/** Iris follows the app-wide API mode; it never mixes mock chats with live data. */
export const irisClient: IrisClient = apiMode === "http" ? new HttpIrisClient() : new MockIrisClient();
