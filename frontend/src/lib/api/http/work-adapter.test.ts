import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KpiRule } from "../work-types";
import { httpAdapter } from "./http-adapter";
import { setCsrfToken } from "./fetcher";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface Call {
  url: string;
  method: string;
  body?: unknown;
  key?: string;
}
let calls: Call[] = [];

function serve(...answers: Response[]) {
  calls = [];
  setCsrfToken("t");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method: init.method ?? "GET",
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        key: headers["Idempotency-Key"],
      });
      return answers.shift() ?? json(500, {});
    }),
  );
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const work = { tasks: [], rules: [], points: [], lastSync: "11:20" };
const rule: KpiRule = {
  id: "",
  name: "On time",
  event: "check_in",
  condition: "late_minutes",
  threshold: 0,
  direction: "reward",
  points: 1,
  departmentIds: [],
  maxPerDay: 1,
  enabled: true,
};

describe("work.execute", () => {
  it("overtime posts the ids and decision and returns WorkData", async () => {
    serve(json(200, work));
    await expect(
      httpAdapter.work.execute({ kind: "overtime", ids: ["ot-1", "ot-2"], status: "approved" }),
    ).resolves.toEqual(work);
    expect(calls).toEqual([
      {
        url: "/api/v1/admin/overtime/decision",
        method: "POST",
        body: { ids: ["ot-1", "ot-2"], status: "approved" },
        key: undefined,
      },
    ]);
  });

  it("rule without a version creates with an idempotency key", async () => {
    serve(json(201, work));
    await expect(httpAdapter.work.execute({ kind: "rule", value: rule })).resolves.toEqual(work);
    expect(calls[0]).toMatchObject({ url: "/api/v1/admin/kpi/rules", method: "POST", body: rule });
    expect(calls[0].key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rule with id and version replaces it with PUT", async () => {
    const saved = { ...rule, id: "rule-1", version: 2 };
    serve(json(200, work));
    await expect(httpAdapter.work.execute({ kind: "rule", value: saved })).resolves.toEqual(work);
    expect(calls).toEqual([
      { url: "/api/v1/admin/kpi/rules/rule-1", method: "PUT", body: saved, key: undefined },
    ]);
  });

  it("deleteRule archives with DELETE and returns WorkData", async () => {
    serve(json(200, work));
    await expect(httpAdapter.work.execute({ kind: "deleteRule", id: "rule-1" })).resolves.toEqual(work);
    expect(calls).toEqual([
      { url: "/api/v1/admin/kpi/rules/rule-1", method: "DELETE", body: undefined, key: undefined },
    ]);
  });

  it("manual sends the command's own idempotency key", async () => {
    const value = {
      employeeId: "IA-1024",
      direction: "reward" as const,
      points: 2,
      reason: "Reviewed",
      notify: true,
    };
    serve(json(201, work));
    await expect(
      httpAdapter.work.execute({ kind: "manual", idempotencyKey: "key-1", value }),
    ).resolves.toEqual(work);
    expect(calls).toEqual([
      { url: "/api/v1/admin/points/manual", method: "POST", body: value, key: "key-1" },
    ]);
  });

  it("sync queues, polls the status and then returns fresh WorkData", async () => {
    vi.useFakeTimers();
    serve(
      json(202, { id: "sync-1", status: "queued" }),
      json(200, { id: "sync-1", status: "running" }),
      json(200, { id: "sync-1", status: "succeeded" }),
      json(200, work),
    );
    const result = httpAdapter.work.execute({ kind: "sync" });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual(work);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST /api/v1/admin/attendance/sync",
      "GET /api/v1/admin/attendance/sync-status?id=sync-1",
      "GET /api/v1/admin/attendance/sync-status?id=sync-1",
      "GET /api/v1/admin/work",
    ]);
    expect(calls[0].key).toBeTruthy();
  });

  it("a failed sync rejects with the server's safe error", async () => {
    serve(
      json(202, { id: "sync-2", status: "queued" }),
      json(200, { id: "sync-2", status: "failed", error: "Device offline" }),
    );
    await expect(httpAdapter.work.execute({ kind: "sync" })).rejects.toMatchObject({
      status: 503,
      code: "upstream_unavailable",
      message: "Device offline",
    });
  });
});

describe("tasks, leave, KPI, points and attendance", () => {
  it("tasks map to /me/tasks routes; create carries a key", async () => {
    const task = { id: "t-1", title: "Banner" };
    serve(json(200, [task]), json(201, task), json(200, task), json(200, task));
    await expect(httpAdapter.tasks.mine()).resolves.toEqual([task]);
    await expect(httpAdapter.tasks.create({ title: "Banner" } as never)).resolves.toEqual(task);
    await expect(httpAdapter.tasks.reschedule("t-1", "2026-11-20")).resolves.toEqual(task);
    await expect(httpAdapter.tasks.setStatus("t-1", "done")).resolves.toEqual(task);
    expect(calls.map(({ key, ...c }) => ({ ...c, keyed: Boolean(key) }))).toEqual([
      { url: "/api/v1/me/tasks", method: "GET", body: undefined, keyed: false },
      { url: "/api/v1/me/tasks", method: "POST", body: { title: "Banner" }, keyed: true },
      { url: "/api/v1/me/tasks/t-1/date", method: "PATCH", body: { due: "2026-11-20" }, keyed: false },
      { url: "/api/v1/me/tasks/t-1/status", method: "PATCH", body: { status: "done" }, keyed: false },
    ]);
  });

  it("leave: mine, apply (keyed), filtered list and decision", async () => {
    const request = { id: "lv-1", status: "approved" };
    serve(json(200, [request]), json(201, request), json(200, [request]), json(200, request));
    await httpAdapter.leave.mine();
    await httpAdapter.leave.apply({ from: "2026-11-20", to: "2026-11-21" } as never);
    await httpAdapter.leave.list({ month: "2026-11", status: "pending" });
    await expect(httpAdapter.leave.decide("lv-1", { status: "approved" })).resolves.toEqual(request);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET /api/v1/me/leave",
      "POST /api/v1/me/leave",
      "GET /api/v1/admin/leave?month=2026-11&status=pending",
      "POST /api/v1/admin/leave/lv-1/decision",
    ]);
    expect(calls[1].key).toBeTruthy();
    expect(calls[3].body).toEqual({ status: "approved" });
  });

  it("KPI candidates, own candidates and decision", async () => {
    const candidate = { id: "kc-1", status: "rejected" };
    serve(json(200, [candidate]), json(200, []), json(200, candidate));
    await httpAdapter.kpi.candidates({ employeeId: "IA-1024", month: "2026-11" });
    await httpAdapter.kpi.mine({ month: "2026-11" });
    const decision = { id: "kc-1", status: "rejected" as const, reason: "Duplicate" };
    await expect(
      httpAdapter.kpi.decide("kc-1", decision),
    ).resolves.toEqual(candidate);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET /api/v1/admin/kpi/candidates?employeeId=IA-1024&month=2026-11",
      "GET /api/v1/me/kpi/candidates?month=2026-11",
      "POST /api/v1/admin/kpi/candidates/kc-1/decision",
    ]);
    expect(calls[2].body).toEqual({ status: "rejected", reason: "Duplicate" });
  });

  it("points and attendance read one employee's month", async () => {
    serve(json(200, [{ id: "p-1" }]), json(200, [{ date: "2026-11-02" }]));
    await expect(httpAdapter.points.listForEmployee("IA-1024", "2026-11")).resolves.toEqual([{ id: "p-1" }]);
    await expect(httpAdapter.attendance.listForEmployee("IA-1024", "2026-11")).resolves.toEqual([
      { date: "2026-11-02" },
    ]);
    expect(calls.map((c) => c.url)).toEqual([
      "/api/v1/employees/IA-1024/points?month=2026-11",
      "/api/v1/employees/IA-1024/attendance?month=2026-11",
    ]);
  });

  it("fingerprint.machineUsers handles plain array and wrapped results", async () => {
    const users = [{ id: 1, registration_id: "1024", name_on_machine: "Test User" }];
    serve(json(200, users), json(200, { count: 1, results: users }));
    await expect(httpAdapter.fingerprint.machineUsers()).resolves.toEqual(users);
    await expect(httpAdapter.fingerprint.machineUsers()).resolves.toEqual(users);
    expect(calls.map((c) => c.url)).toEqual([
      "/api/v1/admin/fingerprint/machine-users",
      "/api/v1/admin/fingerprint/machine-users",
    ]);
  });
});
