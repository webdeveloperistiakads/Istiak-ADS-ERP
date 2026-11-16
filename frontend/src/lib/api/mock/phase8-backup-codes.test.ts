import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKUP_CODE_COUNT,
  backupCodesLeft,
  clearedBackupCodes,
  consumeBackupCode,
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

  it("spends a code once, forgiving case and spaces", () => {
    const state = issueBackupCodes("A", demoCodes);
    expect(backupCodesLeft(state)).toBe(8);
    const used = consumeBackupCode("A", state, " 4k7q-9mz2 ")!;
    expect(backupCodesLeft(used)).toBe(7);
    expect(consumeBackupCode("A", used, "4K7Q-9MZ2")).toBeNull();
    expect(consumeBackupCode("A", used, "ZZZZ-ZZZZ")).toBeNull();
    expect(consumeBackupCode("A", used, "739184")).toBeNull();
    // Another account's identical code list has different digests.
    expect(consumeBackupCode("B", used, "T8XD-3PLN")).toBeNull();
  });

  it("makes every old code useless after a new set or a reset", () => {
    const first = issueBackupCodes("A", demoCodes);
    const next = issueBackupCodes("A", generateBackupCodes(), consumeBackupCode("A", first, demoCodes[0])!);
    expect(next.generationId).toBe(2);
    expect(backupCodesLeft(next)).toBe(8);
    expect(demoCodes.every((code) => consumeBackupCode("A", next, code) === null)).toBe(true);
    // The same codes issued again are a new generation with new digests.
    expect(issueBackupCodes("A", demoCodes, first).codeDigests).not.toEqual(first.codeDigests);
    const cleared = clearedBackupCodes(next);
    expect(backupCodesLeft(cleared)).toBe(0);
    expect(cleared.generationId).toBe(3);
  });
});

describe("backup codes in the mock API", () => {
  it("lists eight demo codes including 4K7Q-9MZ2", () => {
    expect(demoCodes).toHaveLength(8);
    expect(new Set(demoCodes).size).toBe(8);
    expect(demoCodes).toContain("4K7Q-9MZ2");
  });

  it("accepts each backup code once and counts down from 8", async () => {
    await expect(loginWith("4K7Q-9MZ2")).resolves.toMatchObject({ authStep: "done" });
    expect((await api.me.get()).security.backupCodesLeft).toBe(7);
    await expect(loginWith("4K7Q-9MZ2")).rejects.toMatchObject({ code: "invalid_code" });
    await expect(api.auth.verifyCode("T8XD-3PLN")).resolves.toMatchObject({ authStep: "done" });
    expect((await api.me.get()).security.backupCodesLeft).toBe(6);
    // Another account still has all of its own codes.
    await api.auth.logout();
    await api.auth.login("sadia.karim", "Glass@Sky7");
    await expect(api.auth.verifyCode("4K7Q-9MZ2")).resolves.toMatchObject({ authStep: "done" });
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
    await expect(loginWith(codes[0])).rejects.toMatchObject({ code: "invalid_code" });
    // A second regeneration replaces the first set too.
    await api.auth.verifyCode("739184");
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
