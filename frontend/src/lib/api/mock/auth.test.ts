import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPasswordValid } from "@/lib/auth/password-rules";
import { backupCodes } from "./data/auth";
import { demoAccounts, demoLoginsVisible, demoOtp } from "./data/demo-accounts";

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

beforeEach(() => {
  vi.stubGlobal("window", { sessionStorage: memoryStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** Fresh module graph so the in-memory login lock starts at zero. */
async function loadAdapter() {
  vi.resetModules();
  const { mockAdapter } = await import("./mock-adapter");
  return mockAdapter;
}

const admin = demoAccounts.find((account) => account.role === "admin")!;
const employee = demoAccounts.find((account) => account.role === "employee")!;
const firstLogin = demoAccounts.find((account) => account.role === "first_login")!;

describe("demo credentials", () => {
  it("uses the three agreed usernames and one valid password each", () => {
    expect(demoAccounts.map((account) => account.username)).toEqual([
      "sadia.karim",
      "rahim.uddin",
      "ayesha.siddika",
    ]);
    for (const account of demoAccounts) {
      expect(isPasswordValid(account.password)).toBe(true);
    }
    expect(new Set(demoAccounts.map((account) => account.password)).size).toBe(3);
  });

  it("uses a six-digit demo OTP that is not a simple sequence", () => {
    expect(demoOtp).toMatch(/^\d{6}$/);
    expect(demoOtp).not.toBe("000000");
    expect(["123456", "654321", "111111", "121212"]).not.toContain(demoOtp);
  });
});

describe("demo logins visibility", () => {
  it("shows the box in mock mode by default", () => {
    expect(demoLoginsVisible("mock", undefined)).toBe(true);
    expect(demoLoginsVisible("mock", "true")).toBe(true);
    expect(demoLoginsVisible(undefined, undefined)).toBe(false);
  });

  it("hides the box when NEXT_PUBLIC_SHOW_DEMO_LOGINS is false", () => {
    expect(demoLoginsVisible("mock", "false")).toBe(false);
    expect(demoLoginsVisible(undefined, "false")).toBe(false);
  });

  it("hides the box outside mock mode", () => {
    expect(demoLoginsVisible("live", "true")).toBe(false);
  });
});

describe("mock login", () => {
  it("rejects an unknown username and counts the attempt", async () => {
    const api = await loadAdapter();
    await expect(api.auth.login("nobody.here", admin.password)).rejects.toMatchObject({
      code: "invalid_credentials",
      status: 422,
      details: { attemptsLeft: 4 },
    });
    await expect(api.auth.me()).resolves.toBeNull();
  });

  it("rejects a wrong password and counts the attempt", async () => {
    const api = await loadAdapter();
    await expect(api.auth.login(employee.username, "NotThePassword1!")).rejects.toMatchObject({
      code: "invalid_credentials",
      status: 422,
      details: { attemptsLeft: 4 },
    });
    await expect(api.auth.me()).resolves.toBeNull();
  });

  it("signs in each demo account with its own password", async () => {
    for (const account of demoAccounts) {
      const api = await loadAdapter();
      const user = await api.auth.login(account.username, account.password);
      expect(user.username).toBe(account.username);
      expect(user.role).toBe(account.role === "admin" ? "admin" : "employee");
      expect(user.authStep).toBe(account.role === "first_login" ? "new_password" : "verify");
      expect(user.firstLogin).toBe(account.role === "first_login");
    }
  });

  it("locks for 15 minutes after five wrong attempts", async () => {
    const api = await loadAdapter();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(api.auth.login(employee.username, "Wrong@Pass1")).rejects.toMatchObject({
        code: "invalid_credentials",
        details: { attemptsLeft: 4 - attempt },
      });
    }
    await expect(api.auth.login(employee.username, "Wrong@Pass1")).rejects.toMatchObject({
      code: "locked",
      status: 423,
    });
    // Even the correct password is refused while the lock lasts.
    await expect(api.auth.login(employee.username, employee.password)).rejects.toMatchObject({
      code: "locked",
    });
  });
});

describe("mock 2FA", () => {
  it("accepts the demo OTP and rejects every other six-digit code", async () => {
    const api = await loadAdapter();
    await api.auth.login(admin.username, admin.password);
    for (const code of ["482913", "000000", "123456", "739185"]) {
      await expect(api.auth.verifyCode(code)).rejects.toMatchObject({ code: "invalid_code" });
    }
    await expect(api.auth.verifyCode(demoOtp)).resolves.toMatchObject({
      username: admin.username,
      authStep: "done",
    });
  });

  it("accepts a saved backup code at every login", async () => {
    const api = await loadAdapter();
    await api.auth.login(employee.username, employee.password);
    await expect(api.auth.verifyCode(` ${backupCodes[0].toLowerCase()} `)).resolves.toMatchObject({
      username: employee.username,
      authStep: "done",
    });
  });

  it("walks Ayesha's first login with her demo password and the demo OTP", async () => {
    const api = await loadAdapter();
    await expect(api.auth.login(firstLogin.username, firstLogin.password)).resolves.toMatchObject({
      authStep: "new_password",
      firstLogin: true,
    });
    await expect(api.auth.changePassword("Tide@Willow4")).resolves.toMatchObject({
      authStep: "two_factor_setup",
    });
    await expect(api.auth.confirmTwoFactor("111111")).rejects.toMatchObject({
      code: "invalid_code",
    });
    await expect(api.auth.confirmTwoFactor(demoOtp)).resolves.toMatchObject({
      authStep: "backup_codes",
    });
    const codes = await api.auth.backupCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    expect(codes).toContain("4K7Q-9MZ2");
    await expect(api.auth.finishOnboarding()).resolves.toMatchObject({ authStep: "done" });
  });

  it("never accepts a backup code to confirm a new authenticator", async () => {
    const api = await loadAdapter();
    await api.auth.login(firstLogin.username, firstLogin.password);
    await api.auth.changePassword("Tide@Willow4");
    await expect(api.auth.confirmTwoFactor(backupCodes[7])).rejects.toMatchObject({
      code: "invalid_code",
    });
  });

  it("keeps the first-login order: password, then authenticator, then codes", async () => {
    const api = await loadAdapter();
    await api.auth.login(firstLogin.username, firstLogin.password);
    // Later steps are refused until the earlier ones are done.
    await expect(api.auth.twoFactorSetup()).rejects.toMatchObject({ status: 401 });
    await expect(api.auth.confirmTwoFactor(demoOtp)).rejects.toMatchObject({ status: 401 });
    await expect(api.auth.backupCodes()).rejects.toMatchObject({ status: 401 });
    await expect(api.auth.finishOnboarding()).rejects.toMatchObject({ status: 401 });
    await api.auth.changePassword("Tide@Willow4");
    await expect(api.auth.backupCodes()).rejects.toMatchObject({ status: 401 });
    await expect(api.auth.twoFactorSetup()).resolves.toBeDefined();
    await api.auth.confirmTwoFactor(demoOtp);
    // Reloading the codes step shows the same set; nothing is regenerated silently.
    await expect(api.auth.backupCodes()).resolves.toEqual(await api.auth.backupCodes());
    await expect(api.auth.me()).resolves.toMatchObject({ authStep: "backup_codes" });
  });
});
