import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../types";
import { request } from "./fetcher";

interface Call {
  url: string;
  init: RequestInit;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A fake browser: `routes` answers each call in order; csrf calls set the XSRF cookie. */
function fakeServer(...answers: Response[]) {
  const calls: Call[] = [];
  const cookieJar = { cookie: "" };
  vi.stubGlobal("document", cookieJar);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/auth/csrf")) {
        cookieJar.cookie = `XSRF-TOKEN=token-${calls.length}`;
        return new Response(null, { status: 204 });
      }
      return answers.shift() ?? json(500, {});
    }),
  );
  return { calls, cookieJar };
}

const header = (call: Call, name: string) => (call.init.headers as Record<string, string>)[name];

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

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
    const { calls, cookieJar } = fakeServer(new Response(null, { status: 204 }));
    await expect(request("GET", "/auth/me")).resolves.toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(header(calls[0], "X-XSRF-TOKEN")).toBeUndefined();
    expect(cookieJar.cookie).toBe("");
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
    const { calls, cookieJar } = fakeServer(
      json(419, { code: "csrf_token_mismatch" }),
      json(200, { done: 1 }),
    );
    cookieJar.cookie = "XSRF-TOKEN=stale";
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

  it("falls back to csrftoken cookie if XSRF-TOKEN is not set", async () => {
    const { calls, cookieJar } = fakeServer(json(200, { ok: true }));
    cookieJar.cookie = "csrftoken=legacy-token";
    await expect(request("POST", "/auth/login", { body: { username: "b" } })).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(header(calls[0], "X-XSRF-TOKEN")).toBe("legacy-token");
  });

  it("fails cleanly with ApiError and does not loop if 419 repeats", async () => {
    const { calls, cookieJar } = fakeServer(
      json(419, { message: "Your session security token expired. Please try again.", code: "csrf_token_mismatch" }),
      json(419, { message: "Your session security token expired. Please try again.", code: "csrf_token_mismatch" }),
    );
    cookieJar.cookie = "XSRF-TOKEN=broken";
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
