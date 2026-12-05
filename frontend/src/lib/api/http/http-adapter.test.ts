import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { httpAdapter } from "./http-adapter";
import { setCsrfToken } from "./fetcher";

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
  setCsrfToken("t");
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
      json(200, { csrfToken: "after-login" }),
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
      { url: "/api/v1/auth/csrf", method: "GET", body: undefined },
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
});

describe("http read adapter", () => {
  it("maps the aggregate reads to their contract routes", async () => {
    serve(json(200, { kpis: [] }), json(200, { a: 1 }), json(200, { w: 1 }), json(200, { m: 1 }));
    await expect(httpAdapter.dashboard.get()).resolves.toEqual({ kpis: [] });
    await expect(httpAdapter.admin.get()).resolves.toEqual({ a: 1 });
    await expect(httpAdapter.work.get()).resolves.toEqual({ w: 1 });
    await expect(httpAdapter.me.get()).resolves.toEqual({ m: 1 });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET /api/v1/admin/dashboard",
      "GET /api/v1/admin",
      "GET /api/v1/admin/work",
      "GET /api/v1/me",
    ]);
  });

  it("lists, creates and updates departments and roles", async () => {
    const studio = { id: "dept-1", name: "Studio" };
    const designer = { id: "role-1", name: "Designer", departmentId: "dept-1" };
    serve(
      json(200, [studio]),
      json(201, studio),
      json(200, studio),
      json(200, [designer]),
      json(201, designer),
      json(200, designer),
    );
    await expect(httpAdapter.departments.list()).resolves.toEqual([studio]);
    await httpAdapter.departments.save({ name: "Studio" });
    await httpAdapter.departments.save({ id: "dept-1", name: "Studio" });
    await expect(httpAdapter.roles.list()).resolves.toEqual([designer]);
    await httpAdapter.roles.save({ name: "Designer", departmentId: "dept-1" });
    await httpAdapter.roles.save(designer);
    expect(calls).toEqual([
      { url: "/api/v1/admin/departments", method: "GET", body: undefined },
      { url: "/api/v1/admin/departments", method: "POST", body: { name: "Studio" } },
      { url: "/api/v1/admin/departments/dept-1", method: "PATCH", body: { name: "Studio" } },
      { url: "/api/v1/admin/roles", method: "GET", body: undefined },
      { url: "/api/v1/admin/roles", method: "POST", body: { name: "Designer", departmentId: "dept-1" } },
      {
        url: "/api/v1/admin/roles/role-1",
        method: "PATCH",
        body: { name: "Designer", departmentId: "dept-1" },
      },
    ]);
  });

  it("covers employees: list, get (404 -> null), create, update and username checks", async () => {
    const rahim = { id: "IA-1024", username: "rahim.uddin" };
    const input = { username: "rahim.uddin", fullName: "Rahim Uddin" };
    serve(
      json(200, [rahim]),
      json(200, rahim),
      json(404, { code: "not_found", message: "Not found." }),
      json(201, rahim),
      json(200, rahim),
      json(200, true),
      json(200, false),
    );
    const { employees } = httpAdapter;
    await expect(employees.list()).resolves.toEqual([rahim]);
    await expect(employees.get("IA-1024")).resolves.toEqual(rahim);
    await expect(employees.get("IA-9999")).resolves.toBeNull();
    await employees.save(input as never);
    await employees.save({ ...input, id: "IA-1024" } as never, "IA-1024");
    await expect(employees.usernameAvailable("new.person")).resolves.toBe(true);
    await expect(employees.usernameAvailable("rahim uddin", "IA-1024")).resolves.toBe(false);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET /api/v1/admin/employees",
      "GET /api/v1/admin/employees/IA-1024",
      "GET /api/v1/admin/employees/IA-9999",
      "POST /api/v1/admin/employees",
      "PATCH /api/v1/admin/employees/IA-1024",
      "GET /api/v1/admin/employees/username-available?username=new.person",
      "GET /api/v1/admin/employees/username-available?username=rahim+uddin&excludeId=IA-1024",
    ]);
    expect(calls[3].body).toEqual(input);
    expect(calls[4].body).toEqual({ ...input, id: "IA-1024" });
  });

  it("keeps other employee errors as errors", async () => {
    serve(json(403, { code: "forbidden", message: "Admins only." }));
    await expect(httpAdapter.employees.get("IA-1024")).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
  });
});

describe("http credential handoff and re-check", () => {
  it("sends the slip password on create only, never on edit", async () => {
    const rahim = { id: "IA-2001", username: "new.person" };
    const input = { id: "IA-2001", username: "new.person", fullName: "New Person" };
    serve(json(201, rahim), json(200, rahim), json(201, rahim));
    const { employees } = httpAdapter;
    await employees.save({ ...input, tempPassword: "Ads@Slip0Pass7" } as never);
    await employees.save({ ...input, tempPassword: "Ads@Slip0Pass7" } as never, "IA-2001");
    await employees.save({ ...input, tempPassword: "" } as never);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST /api/v1/admin/employees",
      "PATCH /api/v1/admin/employees/IA-2001",
      "POST /api/v1/admin/employees",
    ]);
    expect(calls[0].body).toEqual({ ...input, tempPassword: "Ads@Slip0Pass7" });
    expect(calls[1].body).toEqual(input);
    expect(calls[2].body).toEqual(input);
  });

  it("posts the re-check and the temporary password to their contract routes", async () => {
    serve(new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    await expect(
      httpAdapter.auth.reauthenticate({
        currentPassword: "Glass@Sky7",
        code: "123456",
        purpose: "credential_admin",
      }),
    ).resolves.toBeUndefined();
    await expect(
      httpAdapter.employees.setTemporaryPassword("IA-1024", {
        temporaryPassword: "Ads@Fresh0Pass7",
        reason: "Forgot password",
      }),
    ).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        url: "/api/v1/auth/reauthenticate",
        method: "POST",
        body: { currentPassword: "Glass@Sky7", code: "123456", purpose: "credential_admin" },
      },
      {
        url: "/api/v1/admin/employees/IA-1024/temporary-password",
        method: "POST",
        body: { temporaryPassword: "Ads@Fresh0Pass7", reason: "Forgot password" },
      },
    ]);
  });
});

describe("http branding and Stellar settings", () => {
  it("reads branding, uploads the logo as multipart and builds a versioned logo URL", async () => {
    const sent: { url: string; method: string; body: unknown; headers: Record<string, string> }[] = [];
    setCsrfToken("t");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        sent.push({
          url,
          method: init.method ?? "GET",
          body: init.body,
          headers: init.headers as Record<string, string>,
        });
        const version = sent.length === 3 ? null : "abc123";
        return json(200, { companyName: "Istiak Ads", logoVersion: version });
      }),
    );
    const { branding } = httpAdapter;
    await expect(branding.get()).resolves.toEqual({
      companyName: "Istiak Ads",
      logoUrl: "/api/v1/company/logo?v=abc123",
    });
    const file = new File(["png"], "logo.png", { type: "image/png" });
    await branding.uploadLogo(file);
    await expect(branding.removeLogo()).resolves.toEqual({ companyName: "Istiak Ads", logoUrl: null });
    expect(sent.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET /api/v1/company/branding",
      "POST /api/v1/admin/settings/logo",
      "DELETE /api/v1/admin/settings/logo",
    ]);
    expect(sent[1].body).toBeInstanceOf(FormData);
    expect((sent[1].body as FormData).get("file")).toBeInstanceOf(File);
    expect(sent[1].headers["Content-Type"]).toBeUndefined(); // the browser sets the boundary
    expect(sent[1].headers["X-XSRF-TOKEN"]).toBe("t");
  });

  it("saves the Stellar account and credential write-only", async () => {
    serve(json(200, { configured: true }));
    await expect(
      httpAdapter.settings.saveStellar({ account: "rams-01", credential: "secret" }),
    ).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        url: "/api/v1/admin/integrations/stellar",
        method: "PUT",
        body: { account: "rams-01", credential: "secret" },
      },
    ]);
  });
});
