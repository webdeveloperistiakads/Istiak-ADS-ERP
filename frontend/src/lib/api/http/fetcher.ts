import { t } from "@/lib/i18n";
import { ApiError, type ApiErrorDetails } from "../types";

/**
 * One fetch helper for the live Django API (docs/backend/api-contract.md, "Wire conventions").
 * Credentialed requests (same origin or the NEXT_PUBLIC_API_BASE host), a CSRF header on every
 * mutation, and the
 * contract error body turned into the ApiError the screens already handle.
 */

// The base may carry a mount path (https://host/app). A trailing slash or /api/v1 is dropped so the
// version prefix appears exactly once.
const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/+$/, "").replace(/\/api\/v1$/, "");
export const API_PREFIX = `${API_BASE}/api/v1`;
export const CSRF_HEADER = "X-XSRF-TOKEN";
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

/** Turns an API path the server returned ("/api/v1/...") into a URL on the API host. */
export function apiUrl(path: string): string {
  return path.startsWith("/api/v1/") ? `${API_BASE}${path}` : path;
}

// The token comes from the response body and lives in memory only: on another host the frontend
// cannot read the API's cookies.
let token: string | undefined;
let pending: Promise<void> | undefined;

/** The CSRF token to send as CSRF_HEADER, once bootstrapCsrf() has run. */
export function csrfToken(): string | undefined {
  return token;
}

/** Test seam. */
export function setCsrfToken(value: string): void {
  token = value;
}

/** Forgets the token, e.g. after sign-in rotates it. The next mutation fetches a new one. */
export function clearCsrfToken(): void {
  token = undefined;
}

/** Fetches a fresh token (and sets the API's CSRF cookie). Concurrent callers share one request. */
export function bootstrapCsrf(): Promise<void> {
  pending ??= fetchCsrfToken().finally(() => {
    pending = undefined;
  });
  return pending;
}

async function fetchCsrfToken(): Promise<void> {
  token = undefined;
  const response = await send("GET", "/auth/csrf");
  if (!response.ok) throw await toApiError(response);
  const body = (await response.json().catch(() => ({}))) as { csrfToken?: unknown };
  if (typeof body.csrfToken !== "string" || !body.csrfToken) {
    throw new ApiError(t("api.unexpected"), response.status, "internal_error");
  }
  token = body.csrfToken;
}

async function send(method: Method, path: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
  // FormData (file uploads) sets its own multipart Content-Type with the boundary.
  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  if (!SAFE.has(method) && token) headers[CSRF_HEADER] = token;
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
 * token bootstraps it first; a 419 refreshes the token and retries exactly once.
 */
export async function request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<T> {
  if (!SAFE.has(method) && !token) await bootstrapCsrf();
  let response = await send(method, path, options);
  if (response.status === 419) {
    await bootstrapCsrf();
    response = await send(method, path, options);
  }
  if (!response.ok) throw await toApiError(response);
  if (path === "/auth/login") clearCsrfToken(); // sign-in rotates the token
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
