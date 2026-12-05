import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../types";
import { apiUrl, clearCsrfToken, request, setCsrfToken } from "./fetcher";

interface Call {
  url: string;
  init: RequestInit;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A fake server: `answers` replies to each call in order; csrf calls return a new token. */
function fakeServer(...answers: Response[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/auth/csrf")) return json(200, { csrfToken: `token-${calls.length}` });
      return answers.shift() ?? json(500, {});
    }),
  );
  return { calls };
}

const header = (call: Call, name: string) => (call.init.headers as Record<string, string>)[name];

beforeEach(() => {
  vi.unstubAllGlobals();
  clearCsrfToken();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("http fetch helper", () => {
  it("bootstraps CSRF before the first mutation and sends cookies and the token", async () => {
    const { calls } = fakeServer(json(200, { ok: true }));
    await expect(request("POST", "/auth/login", { body: { username: "a" } })).resolves.toEqual({ ok: true });
    expect(calls.map((c) => c.url)).toEqual(["/api/v1/auth/csrf", "/api/v1/auth/login"]);
    const login = calls[1];
    expect(login.init.credentials).toBe("include");
    expect(header(login, "X-XSRF-TOKEN")).toBe("token-1");
    expect(header(login, "Content-Type")).toBe("application/json");
    expect(login.init.body).toBe('{"username":"a"}');
  });

  it("does not fetch CSRF for reads and returns undefined for 204", async () => {
    const { calls } = fakeServer(new Response(null, { status: 204 }));
    await expect(request("GET", "/auth/me")).resolves.toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(header(calls[0], "X-XSRF-TOKEN")).toBeUndefined();
  });

  it("maps the contract error body to ApiError with attemptsLeft/lockedMinutes only", async () => {
    fakeServer(
      json(422, {
        message: "The username or password is incorrect.",
        code: "invalid_credentials",
        details: { attemptsLeft: 3, other: "x" },
        errors: {},
        requestId: "r1",
      }),
    );
    const error = await request("GET", "/auth/me").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: "invalid_credentials",
      message: "The username or password is incorrect.",
      details: { attemptsLeft: 3 },
    });
    expect((error as ApiError).details).not.toHaveProperty("other");
  });

  it("refreshes CSRF once on 419 and retries the same mutation", async () => {
    const { calls } = fakeServer(
      json(419, { code: "csrf_token_mismatch" }),
      json(200, { done: 1 }),
    );
    setCsrfToken("stale");
    await expect(request("POST", "/auth/verify", { body: { code: "1" } })).resolves.toEqual({ done: 1 });
    expect(calls.map((c) => c.url)).toEqual([
      "/api/v1/auth/verify",
      "/api/v1/auth/csrf",
      "/api/v1/auth/verify",
    ]);
    expect(header(calls[0], "X-XSRF-TOKEN")).toBe("stale");
    expect(header(calls[2], "X-XSRF-TOKEN")).toBe("token-2");
  });

  it("turns non-JSON failures and network errors into safe ApiErrors", async () => {
    fakeServer(new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(request("GET", "/auth/me")).rejects.toMatchObject({ status: 502, code: "internal_error" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(request("GET", "/auth/me")).rejects.toMatchObject({ status: 0, code: "network" });
  });

  it("takes the token from the body, never from this page's cookies", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=from-cookie" });
    const { calls } = fakeServer(json(200, { ok: true }), json(200, { ok: true }));
    await request("POST", "/auth/verify", { body: {} });
    await request("POST", "/auth/verify", { body: {} });
    // One bootstrap, then the token is reused from memory.
    expect(calls.map((c) => c.url)).toEqual([
      "/api/v1/auth/csrf",
      "/api/v1/auth/verify",
      "/api/v1/auth/verify",
    ]);
    expect(header(calls[2], "X-XSRF-TOKEN")).toBe("token-1");
  });

  it("fetches a new token after sign-in, which rotates it", async () => {
    const { calls } = fakeServer(json(200, {}), json(200, {}));
    await request("POST", "/auth/login", { body: {} });
    await request("POST", "/auth/verify", { body: {} });
    expect(calls.map((c) => c.url)).toEqual([
      "/api/v1/auth/csrf",
      "/api/v1/auth/login",
      "/api/v1/auth/csrf",
      "/api/v1/auth/verify",
    ]);
    expect(header(calls[3], "X-XSRF-TOKEN")).toBe("token-3");
  });

  it("shares one bootstrap between concurrent mutations", async () => {
    const { calls } = fakeServer(json(200, {}), json(200, {}));
    await Promise.all([
      request("POST", "/auth/verify", { body: {} }),
      request("POST", "/auth/verify", { body: {} }),
    ]);
    expect(calls.filter((c) => c.url.endsWith("/auth/csrf"))).toHaveLength(1);
  });

  it("does not send the mutation when the bootstrap returns no token", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    await expect(request("POST", "/auth/login", { body: {} })).rejects.toBeInstanceOf(ApiError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    "https://api.example.com/app",
    "https://api.example.com/app/",
    "https://api.example.com/app/api/v1",
    "https://api.example.com/app/api/v1/",
  ])("puts the mount path and /api/v1 exactly once for the base %s", async (base) => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE", base);
    vi.resetModules();
    const fresh = await import("./fetcher");
    expect(fresh.API_PREFIX).toBe("https://api.example.com/app/api/v1");
    expect(fresh.apiUrl("/api/v1/assistant/attachments/a1")).toBe(
      "https://api.example.com/app/api/v1/assistant/attachments/a1",
    );
    expect(apiUrl("blob:local")).toBe("blob:local");
  });

  it("fails cleanly with ApiError and does not loop if 419 repeats", async () => {
    const { calls } = fakeServer(
      json(419, { message: "Your session security token expired. Please try again.", code: "csrf_token_mismatch" }),
      json(419, { message: "Your session security token expired. Please try again.", code: "csrf_token_mismatch" }),
    );
    setCsrfToken("broken");
    await expect(request("POST", "/auth/login", { body: {} })).rejects.toMatchObject({
      status: 419,
      code: "csrf_token_mismatch",
    });
    expect(calls.map((c) => c.url)).toEqual([
      "/api/v1/auth/login",
      "/api/v1/auth/csrf",
      "/api/v1/auth/login",
    ]);
  });
});
