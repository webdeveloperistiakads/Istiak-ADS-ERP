import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKUP_CODE_COUNT,
  backupCodeExpiry,
  backupCodesLeft,
  checkBackupCode,
  clearedBackupCodes,
  generateBackupCodes,
  issueBackupCodes,
} from "@/lib/auth/backup-codes";
import { isBackupCodeFormat } from "@/lib/auth/otp";
import { backupCodes as demoCodes } from "./data/auth";
import { mockAdapter as api } from "./mock-adapter";
import { PHASE8_KEY } from "./phase8-store";
import { RAHIM, signIn, stubSession } from "./test-helpers";

let storage: Map<string, string>;

beforeEach(() => {
  storage = stubSession();
});
afterEach(() => vi.unstubAllGlobals());

async function loginWith(code: string) {
  await api.auth.logout();
  await api.auth.login("rahim.uddin", "Ember@Field9");
  return api.auth.verifyCode(code);
}

describe("backup code logic", () => {
  it("generates eight different, well-formed codes", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(BACKUP_CODE_COUNT);
    expect(BACKUP_CODE_COUNT).toBe(8);
    expect(new Set(codes).size).toBe(8);
    expect(codes.every(isBackupCodeFormat)).toBe(true);
    // A generator that repeats itself still ends with eight different codes.
    let calls = 0;
    const repeating = () => (Math.floor(calls++ / 16) % 9) / 32;
    expect(new Set(generateBackupCodes(repeating)).size).toBe(8);
  });

  it("accepts a code again and again, forgiving case and spaces", () => {
    const state = issueBackupCodes("A", demoCodes);
    expect(checkBackupCode("A", state, " 4k7q-9mz2 ")).toBe(true);
    expect(checkBackupCode("A", state, "4K7Q-9MZ2")).toBe(true);
    expect(backupCodesLeft(state)).toBe(8);
    expect(checkBackupCode("A", state, "ZZZZ-ZZZZ")).toBe(false);
    expect(checkBackupCode("A", state, "739184")).toBe(false);
    // Another account's identical code list has different digests.
    expect(checkBackupCode("B", state, "T8XD-3PLN")).toBe(false);
  });

  it("expires exactly five calendar years after issue", () => {
    const state = issueBackupCodes("A", demoCodes, undefined, new Date("2028-02-29T12:00:00+06:00"));
    const expiry = new Date("2033-02-28T12:00:00+06:00");
    const before = new Date(expiry.getTime() - 1);
    expect(checkBackupCode("A", state, demoCodes[0], before)).toBe(true);
    expect(checkBackupCode("A", state, demoCodes[0], expiry)).toBe(false);
    expect(backupCodesLeft(state, expiry)).toBe(0);
    expect(backupCodeExpiry(state, expiry)).toEqual({
      backupCodesExpireAt: "2033-02-28T12:00+06:00",
      backupCodesExpired: true,
    });
  });

  it("makes every old code useless after a new set or a reset", () => {
    const first = issueBackupCodes("A", demoCodes);
    const next = issueBackupCodes("A", generateBackupCodes(), first);
    expect(next.generationId).toBe(2);
    expect(backupCodesLeft(next)).toBe(8);
    expect(demoCodes.some((code) => checkBackupCode("A", next, code))).toBe(false);
    // The same codes issued again are a new generation with new digests.
    expect(issueBackupCodes("A", demoCodes, first).codeDigests).not.toEqual(first.codeDigests);
    const cleared = clearedBackupCodes(next);
    expect(backupCodesLeft(cleared)).toBe(0);
    expect(backupCodeExpiry(cleared)).toEqual({});
    expect(cleared.generationId).toBe(3);
  });
});

describe("backup codes in the mock API", () => {
  it("lists eight demo codes including 4K7Q-9MZ2", () => {
    expect(demoCodes).toHaveLength(8);
    expect(new Set(demoCodes).size).toBe(8);
    expect(demoCodes).toContain("4K7Q-9MZ2");
  });

  it("accepts a backup code repeatedly without using it up", async () => {
    await expect(loginWith("4K7Q-9MZ2")).resolves.toMatchObject({ authStep: "done" });
    await expect(loginWith("4K7Q-9MZ2")).resolves.toMatchObject({ authStep: "done" });
    const { security } = await api.me.get();
    expect(security.backupCodesLeft).toBe(8);
    expect(security.backupCodesExpireAt).toBe("2031-06-01T10:00+06:00");
    // The admin sees their own set's expiry on the session.
    await api.auth.logout();
    await api.auth.login("sadia.karim", "Glass@Sky7");
    await expect(api.auth.verifyCode("4K7Q-9MZ2")).resolves.toMatchObject({
      authStep: "done",
      backupCodesExpireAt: "2031-06-01T10:00+06:00",
    });
  });

  it("regenerates eight new codes and stops every old one", async () => {
    await signIn("employee");
    const result = await api.me.execute({ kind: "regenerateBackupCodes" });
    const codes = result.backupCodes!;
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    expect(codes.some((code) => demoCodes.includes(code))).toBe(false);
    expect(result.data.security.backupCodesLeft).toBe(8);

    for (const old of demoCodes.slice(0, 3)) {
      await expect(loginWith(old)).rejects.toMatchObject({ code: "invalid_code" });
      await api.auth.logout();
    }
    await expect(loginWith(codes[0])).resolves.toMatchObject({ authStep: "done" });
    await expect(loginWith(codes[0])).resolves.toMatchObject({ authStep: "done" });
    // A second regeneration replaces the first set too.
    await api.me.execute({ kind: "regenerateBackupCodes" });
    await expect(loginWith(codes[1])).rejects.toMatchObject({ code: "invalid_code" });
  }, 20_000);

  it("never stores a raw code or returns one outside the one-time result", async () => {
    await signIn("employee");
    const { backupCodes: codes, data } = await api.me.execute({ kind: "regenerateBackupCodes" });
    const stored = [...storage.values()].join("\n");
    expect(codes!.some((code) => stored.includes(code))).toBe(false);
    expect(JSON.stringify(data)).not.toContain(codes![0]);
    expect(storage.get(PHASE8_KEY)).toContain("codeDigests");
    await signIn("admin");
    expect(JSON.stringify(await api.admin.get())).not.toContain(codes![0]);
  });

  it("clears the codes on an admin 2FA reset and issues 8 again after setup", async () => {
    await signIn("admin");
    const admin = await api.admin.execute({ kind: "reset2fa", employeeId: RAHIM, reason: "Lost phone" });
    expect(admin.security.find((item) => item.employeeId === RAHIM)?.backupCodesLeft).toBe(0);

    await api.auth.logout();
    await expect(api.auth.login("rahim.uddin", "Ember@Field9")).resolves.toMatchObject({
      authStep: "two_factor_setup",
    });
    await expect(api.auth.confirmTwoFactor("4K7Q-9MZ2")).rejects.toMatchObject({ code: "invalid_code" });
    await api.auth.confirmTwoFactor("739184");
    await expect(api.auth.backupCodes()).resolves.toHaveLength(8);
    await api.auth.finishOnboarding();
    expect((await api.me.get()).security.backupCodesLeft).toBe(8);

    await signIn("admin");
    const after = await api.admin.get();
    expect(after.security.find((item) => item.employeeId === RAHIM)?.backupCodesLeft).toBe(8);
    // The demo data keeps one employee nearly out of codes.
    expect(after.security.find((item) => item.employeeId === "IA-1016")?.backupCodesLeft).toBe(1);
    expect(after.security.every((item) => item.backupCodesLeft <= 8)).toBe(true);
  });
});
