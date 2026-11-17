import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { httpAdapter } from "./http-adapter";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const sadia = {
  username: "sadia.karim",
  role: "admin",
  fullName: "Sadia Karim",
  subtitle: "Admin",
  avatarTone: "sky",
  authStep: "verify",
};

let calls: { url: string; method: string; body?: unknown }[] = [];

function serve(...answers: Response[]) {
  calls = [];
  vi.stubGlobal("document", { cookie: "XSRF-TOKEN=t" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        url,
        method: init.method ?? "GET",
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return answers.shift() ?? json(500, {});
    }),
  );
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("http auth adapter", () => {
  it("maps every auth method to its contract route and body", async () => {
    const done = { ...sadia, authStep: "done" };
    serve(
      json(200, sadia),
      json(200, done),
      json(200, { ...sadia, authStep: "two_factor_setup" }),
      json(200, { setupKey: "ABCD EFGH", otpauthUri: "otpauth://totp/x" }),
      json(200, { ...sadia, authStep: "backup_codes" }),
      json(200, ["AAAA-BBBB"]),
      json(200, done),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
    );
    const { auth } = httpAdapter;
    await expect(auth.login("sadia.karim", "Glass@Sky7")).resolves.toEqual(sadia);
    await expect(auth.verifyCode("123456", true)).resolves.toEqual(done);
    await auth.changePassword("New@Pass9");
    await expect(auth.twoFactorSetup()).resolves.toEqual({
      setupKey: "ABCD EFGH",
      otpauthUri: "otpauth://totp/x",
    });
    await auth.confirmTwoFactor("654321");
    await expect(auth.backupCodes()).resolves.toEqual(["AAAA-BBBB"]);
    await auth.finishOnboarding();
    await expect(auth.requestPasswordReset("rahim.uddin")).resolves.toBeUndefined();
    await expect(auth.logout()).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        url: "/api/v1/auth/login",
        method: "POST",
        body: { username: "sadia.karim", password: "Glass@Sky7", remember: false },
      },
      { url: "/api/v1/auth/verify", method: "POST", body: { code: "123456", trustDevice: true } },
      { url: "/api/v1/auth/password", method: "POST", body: { newPassword: "New@Pass9" } },
      { url: "/api/v1/auth/two-factor/setup", method: "GET", body: undefined },
      { url: "/api/v1/auth/two-factor/confirm", method: "POST", body: { code: "654321" } },
      { url: "/api/v1/auth/backup-codes", method: "GET", body: undefined },
      { url: "/api/v1/auth/onboarding/finish", method: "POST", body: {} },
      { url: "/api/v1/auth/password-reset-requests", method: "POST", body: { username: "rahim.uddin" } },
      { url: "/api/v1/auth/logout", method: "POST", body: {} },
    ]);
  });

  it("auth.me returns null on 401 and the session user otherwise", async () => {
    serve(json(401, { code: "unauthenticated", message: "Please sign in to continue." }), json(200, sadia));
    await expect(httpAdapter.auth.me()).resolves.toBeNull();
    await expect(httpAdapter.auth.me()).resolves.toEqual(sadia);
  });

  it("keeps lock and wrong-code errors for the login screens", async () => {
    serve(
      json(423, { code: "locked", message: "Too many failed attempts.", details: { lockedMinutes: 15 } }),
      json(422, { code: "invalid_code", message: "That code is not valid.", details: { attemptsLeft: 2 } }),
    );
    await expect(httpAdapter.auth.login("x", "y")).rejects.toMatchObject({
      status: 423,
      code: "locked",
      details: { lockedMinutes: 15 },
    });
    await expect(httpAdapter.auth.verifyCode("000000")).rejects.toMatchObject({
      code: "invalid_code",
      details: { attemptsLeft: 2 },
    });
  });

  it("rejects every non-auth method with a clear not-connected error and no request", async () => {
    serve();
    await expect(httpAdapter.dashboard.get()).rejects.toMatchObject({
      code: "not_connected",
      message: expect.stringContaining("dashboard.get"),
    });
    await expect(httpAdapter.tasks.mine()).rejects.toMatchObject({ code: "not_connected" });
    await expect(httpAdapter.shell.notifications()).rejects.toMatchObject({ code: "not_connected" });
    expect(calls).toEqual([]);
  });
});
