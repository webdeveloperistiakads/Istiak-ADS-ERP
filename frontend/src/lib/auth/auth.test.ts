import { describe, expect, it } from "vitest";
import type { AuthStep, SessionUser, UserRole } from "@/types";
import { authRoutes, destinationFor, homeRoutes, resolveRedirect } from "./guard";
import {
  attemptsLeft,
  currentLockState,
  initialLockState,
  isLocked,
  LOCK_MINUTES,
  minutesUntilUnlock,
  registerFailure,
} from "./lockout";
import { isBackupCodeFormat, isOtpFormat, mockCheckOtp, normalizeBackupCode } from "./otp";
import { checkPassword, isPasswordValid, passwordStrength } from "./password-rules";
import { demoOtp } from "@/lib/api/mock/data/demo-accounts";

describe("password rules", () => {
  it("needs 8+ characters, 1 uppercase, 1 number and 1 symbol", () => {
    expect(isPasswordValid("Ads@7k2Q9m")).toBe(true);
    expect(checkPassword("Ads@7k2Q9m")).toEqual({
      length: true,
      uppercase: true,
      number: true,
      symbol: true,
    });
  });

  it("reports each missing rule", () => {
    expect(checkPassword("Ab1!")).toMatchObject({ length: false });
    expect(checkPassword("lowercase1!")).toMatchObject({ uppercase: false });
    expect(checkPassword("NoNumber!!")).toMatchObject({ number: false });
    expect(checkPassword("NoSymbol12")).toMatchObject({ symbol: false });
    expect(isPasswordValid("NoSymbol12")).toBe(false);
  });

  it("does not count spaces as symbols", () => {
    expect(checkPassword("Pass word1").symbol).toBe(false);
  });

  it("scores strength as the number of rules met", () => {
    expect(passwordStrength("")).toBe(0);
    expect(passwordStrength("abc")).toBe(0);
    expect(passwordStrength("abcdefgh")).toBe(1);
    expect(passwordStrength("Abcdefgh")).toBe(2);
    expect(passwordStrength("Abcdefg1")).toBe(3);
    expect(passwordStrength("Abcdef1!")).toBe(4);
  });
});

describe("OTP check (mock)", () => {
  it("accepts only the fixed demo OTP", () => {
    expect(mockCheckOtp(demoOtp, demoOtp)).toBe(true);
    expect(mockCheckOtp("482913", demoOtp)).toBe(false);
    expect(mockCheckOtp("123456", demoOtp)).toBe(false);
  });

  it("rejects 000000", () => {
    expect(isOtpFormat("000000")).toBe(true);
    expect(mockCheckOtp("000000", demoOtp)).toBe(false);
  });

  it("rejects anything that is not six digits", () => {
    for (const code of ["", "12345", "1234567", "12a456", "12 456", "１２３４５６"]) {
      expect(mockCheckOtp(code, demoOtp)).toBe(false);
    }
  });

  it("recognises backup codes", () => {
    expect(isBackupCodeFormat("4K7Q-9MZ2")).toBe(true);
    expect(isBackupCodeFormat(" 4k7q-9mz2 ")).toBe(true);
    expect(normalizeBackupCode(" 4k7q-9mz2 ")).toBe("4K7Q-9MZ2");
    expect(isBackupCodeFormat("4K7Q9MZ2")).toBe(false);
    expect(isBackupCodeFormat("482913")).toBe(false);
  });
});

describe("lock counter", () => {
  const start = 1_000_000;
  const fail = (times: number, now = start) =>
    Array.from({ length: times }).reduce(
      (state: typeof initialLockState) => registerFailure(state, now),
      initialLockState,
    );

  it("counts down the attempts left", () => {
    expect(attemptsLeft(initialLockState)).toBe(5);
    expect(attemptsLeft(fail(1))).toBe(4);
    expect(attemptsLeft(fail(4))).toBe(1);
    expect(isLocked(fail(4), start)).toBe(false);
  });

  it("locks for 15 minutes on the 5th wrong attempt", () => {
    const state = fail(5);
    expect(attemptsLeft(state)).toBe(0);
    expect(isLocked(state, start)).toBe(true);
    expect(state.lockedUntil).toBe(start + LOCK_MINUTES * 60_000);
    expect(minutesUntilUnlock(state, start)).toBe(15);
    expect(minutesUntilUnlock(state, start + 14.5 * 60_000)).toBe(1);
  });

  it("ignores further attempts while locked", () => {
    const state = fail(5);
    expect(registerFailure(state, start + 60_000)).toEqual(state);
  });

  it("unlocks after 15 minutes with five fresh attempts", () => {
    const state = fail(5);
    const later = start + LOCK_MINUTES * 60_000;
    expect(isLocked(state, later - 1)).toBe(true);
    expect(isLocked(state, later)).toBe(false);
    expect(currentLockState(state, later)).toEqual(initialLockState);
    expect(attemptsLeft(registerFailure(state, later))).toBe(4);
  });
});

describe("route guard", () => {
  const user = (role: UserRole, authStep: AuthStep): SessionUser => ({
    username: role === "admin" ? "sadia.karim" : "rahim.uddin",
    role,
    fullName: "Test User",
    subtitle: "",
    avatarTone: "sky",
    firstLogin: authStep === "new_password",
    authStep,
  });
  const admin = user("admin", "done");
  const employee = user("employee", "done");

  it("sends signed-out visitors to /login", () => {
    for (const path of ["/", "/admin/dashboard/", "/me/dashboard/", "/login/verify/", "/login/welcome/"]) {
      expect(resolveRedirect(null, path)).toBe(authRoutes.login);
    }
    expect(resolveRedirect(null, "/login/")).toBeNull();
    expect(resolveRedirect(null, "/login/forgot/")).toBeNull();
  });

  it("sends each role to its own panel", () => {
    expect(destinationFor(admin)).toBe(homeRoutes.admin);
    expect(destinationFor(employee)).toBe(homeRoutes.employee);
    expect(resolveRedirect(admin, "/")).toBe("/admin/dashboard/");
    expect(resolveRedirect(employee, "/")).toBe("/me/dashboard/");
    expect(resolveRedirect(admin, "/admin/employees/")).toBeNull();
    expect(resolveRedirect(employee, "/me/tasks/")).toBeNull();
  });

  it("keeps people out of the other panel", () => {
    expect(resolveRedirect(employee, "/admin/dashboard/")).toBe("/me/dashboard/");
    expect(resolveRedirect(admin, "/me/dashboard/")).toBe("/admin/dashboard/");
  });

  it("keeps signed-in people off the auth pages", () => {
    for (const path of Object.values(authRoutes)) {
      expect(resolveRedirect(employee, path)).toBe("/me/dashboard/");
    }
  });

  it("walks a first login through every step in order", () => {
    const steps: [AuthStep, string[]][] = [
      ["new_password", [authRoutes.welcome, authRoutes.newPassword]],
      ["two_factor_setup", [authRoutes.twoFactorSetup]],
      ["backup_codes", [authRoutes.backupCodes]],
    ];
    const stepPages = steps.flatMap(([, pages]) => pages);
    for (const [step, pages] of steps) {
      const current = user("employee", step);
      expect(destinationFor(current)).toBe(pages[0]);
      for (const page of pages) expect(resolveRedirect(current, page)).toBeNull();
      // Back to an earlier step, or skipping ahead, returns to the current step.
      for (const other of stepPages.filter((page) => !pages.includes(page))) {
        expect(resolveRedirect(current, other)).toBe(pages[0]);
      }
      expect(resolveRedirect(current, "/me/dashboard/")).toBe(pages[0]);
    }
  });

  it("holds every later login at the 2FA code until it is entered", () => {
    const pending = user("admin", "verify");
    expect(resolveRedirect(pending, "/")).toBe(authRoutes.verify);
    expect(resolveRedirect(pending, "/admin/dashboard/")).toBe(authRoutes.verify);
    expect(resolveRedirect(pending, "/login/2fa-setup/")).toBe(authRoutes.verify);
    expect(resolveRedirect(pending, authRoutes.verify)).toBeNull();
    // Going back to the login form is allowed ("Not you?").
    expect(resolveRedirect(pending, authRoutes.login)).toBeNull();
  });

  it("works without a trailing slash and leaves public pages alone", () => {
    expect(resolveRedirect(null, "/admin/dashboard")).toBe(authRoutes.login);
    expect(resolveRedirect(employee, "/login")).toBe("/me/dashboard/");
    expect(resolveRedirect(null, "/dev/design-system/")).toBeNull();
    expect(resolveRedirect(employee, "/dev/design-system/")).toBeNull();
  });
});
