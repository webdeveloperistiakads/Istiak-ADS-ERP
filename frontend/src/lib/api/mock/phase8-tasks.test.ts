import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { mockAdapter as api } from "./mock-adapter";
import { readWork } from "./work-store";
import type { WorkCommand } from "../work-types";
import { ownTaskSections } from "@/lib/logic/tasks";
import { ownTaskSchema } from "@/lib/schemas/tasks";

const input = { title: "Prepare campaign", priority: "medium" as const, bucket: "today" as const };
const methods = [
  () => api.tasks.mine(),
  () => api.tasks.create(input),
  () => api.tasks.reschedule("unknown", "2026-11-15"),
  () => api.tasks.setStatus("unknown", "done"),
];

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

async function login(admin = false) {
  await api.auth.login(admin ? "sadia.karim" : "rahim.uddin", admin ? "Glass@Sky7" : "Ember@Field9");
  await api.auth.verifyCode("739184");
}

describe("employee-owned tasks", () => {
  it.each(methods.map((method, index) => [index, method] as const))(
    "method %i requires completed employee session",
    async (_, method) => {
      await expect(method()).rejects.toMatchObject({ status: 401 });
      await login(true);
      await expect(method()).rejects.toMatchObject({ status: 403 });
      await api.auth.logout();
      await api.auth.login("rahim.uddin", "Ember@Field9");
      await expect(method()).rejects.toMatchObject({ status: 401 });
    },
  );

  it("creates today's task owned by the session and ignores spoofed fields", async () => {
    await login();
    const task = await api.tasks.create({ ...input, ...{ employeeId: "IA-1001", status: "done" } });
    expect(task).toMatchObject({
      employeeId: "IA-1024",
      createdBy: "IA-1024",
      due: "2026-11-10",
      status: "pending",
    });
    expect((await api.tasks.mine()).every((item) => item.employeeId === "IA-1024")).toBe(true);
    expect(readWork().tasks.find((item) => item.id === task.id)).toEqual(task);
  });

  it("requires a future upcoming date and optional client remains optional", async () => {
    await login();
    for (const due of [undefined, "2026-11-10", "2026-02-30"]) {
      await expect(api.tasks.create({ ...input, bucket: "upcoming", due })).rejects.toMatchObject({
        status: 422,
      });
    }
    const task = await api.tasks.create({ ...input, bucket: "upcoming", due: "2026-11-12" });
    expect(task.originalDue).toBe("2026-11-12");
    expect(ownTaskSchema.safeParse({ ...input, title: " " }).success).toBe(false);
  });

  it("reschedules own tasks and keeps the original deadline and section rollover", async () => {
    await login();
    const task = await api.tasks.create({ ...input, bucket: "upcoming", due: "2026-11-12" });
    const moved = await api.tasks.reschedule(task.id, "2026-11-10");
    expect(moved.originalDue).toBe("2026-11-12");
    expect(ownTaskSections([moved], "2026-11-10").today).toHaveLength(1);
    expect(ownTaskSections([task], "2026-11-12").today).toHaveLength(1);
    await expect(api.tasks.reschedule(task.id, "2026-11-09")).rejects.toMatchObject({ status: 422 });
    await api.tasks.setStatus(task.id, "done");
    await expect(api.tasks.reschedule(task.id, "2026-11-15")).rejects.toMatchObject({ status: 409 });
  });

  it("denies foreign/missing task IDs identically for both writes", async () => {
    await login();
    const foreign = readWork().tasks.find((task) => task.employeeId !== "IA-1024")!;
    for (const id of [foreign.id, "missing"]) {
      await expect(api.tasks.reschedule(id, "2026-11-15")).rejects.toMatchObject({ status: 404 });
      await expect(api.tasks.setStatus(id, "done")).rejects.toMatchObject({ status: 404 });
    }
  });

  it("retains legacy audit and records one completion event across toggles", async () => {
    await login();
    const original = (await api.tasks.mine()).find((task) => task.legacyAssignedBy)!;
    expect(original.createdBy).toBe(original.employeeId);
    await api.tasks.setStatus(original.id, "done");
    await api.tasks.setStatus(original.id, "pending");
    await api.tasks.reschedule(original.id, "2026-12-30");
    await api.tasks.setStatus(original.id, "done");
    expect(readWork().events.filter((event) => event.id === `task-completed:${original.id}`)).toHaveLength(1);
  });

  it("rejects removed admin creation/status commands even through direct API calls", async () => {
    await login(true);
    const before = readWork().tasks;
    for (const kind of ["createTask", "taskStatus"]) {
      await expect(api.work.execute({ kind } as unknown as WorkCommand)).rejects.toMatchObject({
        status: 422,
      });
    }
    expect((await api.work.get()).tasks).toEqual(before);
  });
});
