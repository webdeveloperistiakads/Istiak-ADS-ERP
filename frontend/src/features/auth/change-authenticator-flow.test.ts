import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backupCodes } from "@/lib/api/mock/data/auth";
import { demoAccounts, demoOtp } from "@/lib/api/mock/data/demo-accounts";
import { ApiError, type ApiClient } from "@/lib/api/types";
import { t } from "@/lib/i18n";
import {
  backupCodeErrorMessage,
  confirmNewAuthenticator,
  finishChange,
  normalizeBackupCode,
  startChange,
} from "./change-authenticator-flow";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.stubGlobal("window", { sessionStorage: memoryStorage(), localStorage: memoryStorage() });
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function signedInMock(role: "admin" | "employee") {
  vi.resetModules();
  const { mockAdapter } = await import("@/lib/api/mock/mock-adapter");
  const account = demoAccounts.find((item) => item.role === role)!;
  await mockAdapter.auth.login(account.username, account.password);
  await mockAdapter.auth.verifyCode(demoOtp);
  return mockAdapter;
}

describe("backup code input", () => {
  it("normalizes case, spaces and a missing dash", () => {
    expect(normalizeBackupCode(" 4k7q-9mz2 ")).toBe("4K7Q-9MZ2");
    expect(normalizeBackupCode("4K7Q 9MZ2")).toBe("4K7Q-9MZ2");
    expect(normalizeBackupCode("4k7q9mz2")).toBe("4K7Q-9MZ2");
  });

  it("refuses a 6-digit code locally without calling the server", async () => {
    const auth = { startAuthenticatorChange: vi.fn() } as unknown as ApiClient["auth"];
    await expect(startChange(auth, "123456")).rejects.toMatchObject({ code: "validation" });
    expect(auth.startAuthenticatorChange).not.toHaveBeenCalled();
  });

  it("explains wrong, replaced, locked and malformed codes", () => {
    expect(backupCodeErrorMessage(null)).toBeNull();
    expect(backupCodeErrorMessage(new ApiError("x", 422, "invalid_code"))).toBe(t("auth.change.wrongCode"));
    expect(backupCodeErrorMessage(new ApiError("x", 422, "invalid_code", { attemptsLeft: 2 }))).toBe(
      t("auth.change.wrongCodeLeft", { count: 2 }),
    );
    expect(backupCodeErrorMessage(new ApiError("x", 423, "locked", { lockedMinutes: 15 }))).toBe(
      t("auth.locked", { minutes: 15 }),
    );
    expect(backupCodeErrorMessage(new ApiError("x", 422, "validation"))).toBe(t("auth.change.codeShape"));
    expect(t("auth.change.wrongCode")).toMatch(/wrong, expired or replaced/);
    expect(t("auth.change.oldKeepsWorking")).toBe(
      "Your old authenticator keeps working until you confirm the new one.",
    );
  });
});

describe.each(["admin", "employee"] as const)("change authenticator in mock mode (%s)", (role) => {
  it("walks code → new QR → new phone code → 8 new codes → done", async () => {
    const api = await signedInMock(role);
    await expect(startChange(api.auth, backupCodes[0].toLowerCase())).resolves.toBe("setup");
    await expect(api.auth.me()).resolves.toMatchObject({ authStep: "two_factor_setup" });

    const setup = await api.auth.twoFactorSetup();
    expect(setup.setupKey).toBeTruthy();
    await expect(confirmNewAuthenticator(api.auth, "111111")).rejects.toMatchObject({ code: "invalid_code" });
    await expect(confirmNewAuthenticator(api.auth, demoOtp)).resolves.toBe("codes");

    const codes = await api.auth.backupCodes();
    expect(codes).toHaveLength(8);
    expect(codes).not.toEqual(backupCodes);
    await expect(finishChange(api.auth)).resolves.toMatchObject({ authStep: "done" });

    // The old set no longer works at sign-in; a new code does.
    const account = demoAccounts.find((item) => item.role === role)!;
    await api.auth.login(account.username, account.password);
    await expect(api.auth.verifyCode(backupCodes[1])).rejects.toMatchObject({ code: "invalid_code" });
    await expect(api.auth.verifyCode(codes[0])).resolves.toMatchObject({ authStep: "done" });
  });

  it("refuses a replaced or wrong backup code and stays signed in", async () => {
    const api = await signedInMock(role);
    await startChange(api.auth, backupCodes[2]);
    await api.auth.confirmTwoFactor(demoOtp);
    await api.auth.backupCodes();
    await api.auth.finishOnboarding();

    const replaced = await startChange(api.auth, backupCodes[2]).catch((error: unknown) => error);
    expect(replaced).toMatchObject({ code: "invalid_code" });
    // Same module graph as the freshly loaded adapter, so ApiError is the same class.
    const flow = await import("./change-authenticator-flow");
    expect(flow.backupCodeErrorMessage(replaced)).toMatch(/wrong, expired or replaced/);
    await expect(startChange(api.auth, "ZZZZ-ZZZZ")).rejects.toMatchObject({ code: "invalid_code" });
    await expect(api.auth.me()).resolves.toMatchObject({ authStep: "done" });
  });
});

describe("change authenticator in HTTP mode", () => {
  it("sends the backup code to the move route, then the normal setup routes", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const answers = [
      json(200, { data: {} }),
      json(200, { setupKey: "ABCD EFGH", otpauthUri: "otpauth://totp/x" }),
      json(200, { authStep: "backup_codes" }),
      json(200, ["AAAA-BBBB"]),
      json(200, { authStep: "done" }),
      json(422, { message: "Wrong", code: "invalid_code", details: { attemptsLeft: 4 } }),
    ];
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
    vi.resetModules();
    const { httpAdapter } = await import("@/lib/api/http/http-adapter");
    (await import("@/lib/api/http/fetcher")).setCsrfToken("t");
    const { startChange, confirmNewAuthenticator, finishChange, backupCodeErrorMessage } = await import(
      "./change-authenticator-flow"
    );
    const { auth } = httpAdapter;

    await expect(startChange(auth, "abcd efgh")).resolves.toBe("setup");
    await auth.twoFactorSetup();
    await confirmNewAuthenticator(auth, "654321");
    await expect(auth.backupCodes()).resolves.toEqual(["AAAA-BBBB"]);
    await expect(finishChange(auth)).resolves.toMatchObject({ authStep: "done" });
    const wrong = await startChange(auth, "ABCD-EFGH").catch((error: unknown) => error);
    expect(backupCodeErrorMessage(wrong)).toBe(t("auth.change.wrongCodeLeft", { count: 4 }));

    expect(calls.map(({ url, method, body }) => [method, url, body])).toEqual([
      ["POST", "/api/v1/me/security/authenticator/move", { code: "ABCD-EFGH" }],
      ["GET", "/api/v1/auth/two-factor/setup", undefined],
      ["POST", "/api/v1/auth/two-factor/confirm", { code: "654321" }],
      ["GET", "/api/v1/auth/backup-codes", undefined],
      ["POST", "/api/v1/auth/onboarding/finish", {}],
      ["POST", "/api/v1/me/security/authenticator/move", { code: "ABCD-EFGH" }],
    ]);
  });
});
