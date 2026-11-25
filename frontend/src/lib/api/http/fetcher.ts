import { t } from "@/lib/i18n";
import { ApiError, type ApiErrorDetails } from "../types";

/**
 * One fetch helper for the live Django API (docs/backend/api-contract.md, "Wire conventions").
 * Same-origin cookies (session + XSRF-TOKEN), CSRF header on every mutation, and the
 * contract error body turned into the ApiError the screens already handle.
 */

export const API_PREFIX = `${process.env.NEXT_PUBLIC_API_BASE ?? ""}/api/v1`;
const CSRF_COOKIE = "XSRF-TOKEN";
const CSRF_HEADER = "X-XSRF-TOKEN";
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

interface ErrorBody {
  message?: unknown;
  code?: unknown;
  details?: ApiErrorDetails;
}

function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const cookies = document.cookie.split(";").map((part) => part.trim());
  const prefix = `${name}=`;
  const found = cookies.find((part) => part.startsWith(prefix));
  if (found) return decodeURIComponent(found.slice(prefix.length));
  if (name === CSRF_COOKIE) {
    const fallback = cookies.find((part) => part.startsWith("csrftoken="));
    if (fallback) return decodeURIComponent(fallback.slice("csrftoken=".length));
  }
  return undefined;
}

/** Sets the XSRF-TOKEN cookie (204). Called before the first mutation and after a 419. */
export async function bootstrapCsrf(): Promise<void> {
  await send("GET", "/auth/csrf");
}

async function send(method: Method, path: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
  // FormData (file uploads) sets its own multipart Content-Type with the boundary.
  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  if (!SAFE.has(method)) {
    const token = readCookie(CSRF_COOKIE);
    if (token) headers[CSRF_HEADER] = token;
  }
  const controller = options.timeoutMs ? new AbortController() : undefined;
  const timer =
    controller && options.timeoutMs
      ? setTimeout(() => controller.abort(), options.timeoutMs)
      : undefined;
  try {
    return await fetch(`${API_PREFIX}${path}`, {
      method,
      headers,
      credentials: "include",
      signal: controller?.signal,
      body:
        options.body === undefined
          ? undefined
          : isForm
            ? (options.body as FormData)
            : JSON.stringify(options.body),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError("Request timed out. Please try again.", 408, "timeout");
    }
    throw new ApiError(t("api.offline"), 0, "network");
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function toApiError(response: Response): Promise<ApiError> {
  let body: ErrorBody = {};
  try {
    body = (await response.json()) as ErrorBody;
  } catch {
    // Non-JSON failure (proxy page, empty body): fall back to a safe message.
  }
  const code = typeof body.code === "string" ? body.code : "internal_error";
  const message = typeof body.message === "string" && body.message ? body.message : t("api.unexpected");
  const details: ApiErrorDetails = {};
  if (typeof body.details?.attemptsLeft === "number") details.attemptsLeft = body.details.attemptsLeft;
  if (typeof body.details?.lockedMinutes === "number") details.lockedMinutes = body.details.lockedMinutes;
  return new ApiError(message, response.status, code, details);
}

/**
 * Sends one request and returns the parsed JSON (undefined for 204). A mutation without a CSRF
 * cookie bootstraps it first; a 419 refreshes the token and retries exactly once.
 */
export async function request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<T> {
  if (!SAFE.has(method) && !readCookie(CSRF_COOKIE)) await bootstrapCsrf();
  let response = await send(method, path, options);
  if (response.status === 419) {
    await bootstrapCsrf();
    response = await send(method, path, options);
  }
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const http = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, options),
  post: <T>(path: string, body: unknown = {}, options?: RequestOptions) =>
    request<T>("POST", path, { ...options, body }),
  put: <T>(path: string, body: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, { ...options, body }),
  patch: <T>(path: string, body: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: RequestOptions) => request<T>("DELETE", path, options),
};
