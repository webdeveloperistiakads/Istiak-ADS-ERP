import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkCommand } from "../work-types";
import { mockAdapter } from "./mock-adapter";
import { readWork } from "./work-store";
import { readAdmin, writeAdmin } from "./admin-c-store";
import { payrollRows } from "@/lib/logic/admin-c";
import { readPeople } from "./store";

const input = {
  employeeId: "IA-1024",
  direction: "reward" as const,
  points: 2,
  reason: "  Extra client support  ",
  notify: true,
};

function command(patch: Partial<typeof input> = {}): Extract<WorkCommand, { kind: "manual" }> {
  return { kind: "manual", idempotencyKey: "manual-test-1", value: { ...input, ...patch } };
}

async function signIn(role: "admin" | "employee" = "admin") {
  const [username, password] =
    role === "admin" ? ["sadia.karim", "Glass@Sky7"] : ["rahim.uddin", "Ember@Field9"];
  await mockAdapter.auth.login(username, password);
  await mockAdapter.auth.verifyCode("739184");
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("Phase 8 immutable manual points", () => {
  it("requires a completed admin session with 401/403 before validation", async () => {
    const before = readWork().points;
    await expect(mockAdapter.work.execute(command())).rejects.toMatchObject({ status: 401 });
    await signIn("employee");
    await expect(mockAdapter.work.execute(command())).rejects.toMatchObject({ status: 403 });
    expect(readWork().points).toEqual(before);
  });

  it("records session identity and applies an immutable signed adjustment once", async () => {
    await signIn();
    const before = readWork().points;
    const first = await mockAdapter.work.execute(command());
    const retry = await mockAdapter.work.execute(command());
    expect(retry.points).toEqual(first.points);
    expect(first.points).toHaveLength(before.length + readAdmin().historicalPoints.length + 1);
    expect(first.points[0]).toMatchObject({
      points: 2,
      reason: "Extra client support",
      createdBy: "sadia.karim",
      source: { kind: "manual", by: "Sadia Karim" },
      notify: true,
    });
    expect(first.points[0].createdAt).toBeDefined();
    expect(readWork().points.slice(1)).toEqual(before);
  });

  it.each([{ reason: " " }, { reason: "x".repeat(201) }, { points: 0 }, { points: -1 }, { points: 1.5 }])(
    "rejects invalid reason or magnitude %j without changing ledger",
    async (patch) => {
      await signIn();
      const before = readWork().points;
      await expect(mockAdapter.work.execute(command(patch))).rejects.toMatchObject({ status: 422 });
      expect(readWork().points).toEqual(before);
    },
  );

  it("rejects conflicting request-key reuse without a second entry", async () => {
    await signIn();
    await mockAdapter.work.execute(command());
    const before = readWork().points;
    await expect(mockAdapter.work.execute(command({ points: 3 }))).rejects.toMatchObject({ status: 409 });
    expect(readWork().points).toEqual(before);
  });

  it("adds a linked opposite correction instead of editing the original", async () => {
    await signIn();
    const original = (await mockAdapter.work.execute(command())).points[0];
    const corrected = await mockAdapter.work.execute({
      kind: "manual",
      idempotencyKey: "manual-correction",
      value: {
        ...input,
        direction: "deduct",
        reason: "Correct duplicate award",
        adjustsEntryId: original.id,
      },
    });
    expect(corrected.points[0]).toMatchObject({ points: -2, adjustsEntryId: original.id });
    expect(corrected.points.find((point) => point.id === original.id)).toEqual(original);
    const wrongDirection = {
      kind: "manual" as const,
      idempotencyKey: "invalid-correction",
      value: { ...input, adjustsEntryId: original.id },
    };
    await expect(mockAdapter.work.execute(wrongDirection)).rejects.toMatchObject({ status: 422 });
  });

  it("never lets the corrections to one entry exceed its original amount", async () => {
    await signIn();
    const original = (await mockAdapter.work.execute(command({ points: 3 }))).points[0];
    const correct = (key: string, points: number) =>
      mockAdapter.work.execute({
        kind: "manual",
        idempotencyKey: key,
        value: {
          ...input,
          direction: "deduct",
          points,
          reason: "Partial correction",
          adjustsEntryId: original.id,
        },
      });
    await expect(correct("too-much", 4)).rejects.toMatchObject({ status: 422 });
    await correct("first-part", 2);
    await expect(correct("over-total", 2)).rejects.toMatchObject({ status: 422 });
    const data = await correct("rest", 1);
    const linked = data.points.filter((point) => point.adjustsEntryId === original.id);
    expect(linked.reduce((sum, point) => sum + point.points, 0)).toBe(-3);
    await expect(correct("nothing-left", 1)).rejects.toMatchObject({ status: 422 });
  });

  it("stamps new entries with a UTC ISO instant", async () => {
    await signIn();
    const data = await mockAdapter.work.execute(command());
    expect(data.points[0].createdAt).toBe("2026-11-10T05:30:00.000Z");
  });

  it("uses the current date and ignores attempted backdating or audit spoofing", async () => {
    await signIn();
    const value = { ...input, date: "2026-10-01", createdBy: "other.admin", pointsTotal: 9999 };
    const data = await mockAdapter.work.execute({ kind: "manual", idempotencyKey: "no-spoof", value });
    expect(data.points[0]).toMatchObject({ date: "2026-11-10", createdBy: "sadia.karim", points: 2 });
  });

  it("honors notification intent and refuses a finalized current payroll", async () => {
    await signIn();
    await mockAdapter.work.execute(command({ notify: false }));
    await mockAdapter.auth.logout();
    await signIn("employee");
    expect(
      (await mockAdapter.shell.notifications()).some((item) => item.body === "Extra client support"),
    ).toBe(false);
    await mockAdapter.auth.logout();
    await signIn();
    const admin = readAdmin();
    admin.finalized.push({
      month: "2026-11",
      rows: payrollRows(readPeople().employees, readWork(), admin, "2026-11"),
      policy: { ...admin.settings },
      points: readWork().points,
      attendance: readWork().attendance,
    });
    writeAdmin(admin);
    await expect(mockAdapter.work.execute({ ...command(), idempotencyKey: "closed" })).rejects.toMatchObject({
      status: 409,
    });
  });
});
