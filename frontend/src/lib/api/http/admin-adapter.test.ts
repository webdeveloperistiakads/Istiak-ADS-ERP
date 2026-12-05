import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSettings } from "../admin-c-types";
import { setTemporaryPassword } from "./admin-adapter";
import { httpAdapter } from "./http-adapter";
import { setCsrfToken } from "./fetcher";

const value: AdminSettings = {
  name: "Istiak Ads",
  phone: "",
  address: "",
  timezone: "Asia/Dhaka",
  currency: "BDT",
  officeStart: "10:00",
  officeEnd: "19:00",
  graceMinutes: 10,
  latesPerDeduction: 3,
  salaryDayDivisor: 30,
  pointValue: 100,
  lateKpiEnabled: true,
  syncInterval: 5,
  stellarKey: "********",
  notifications: { points: true, complaints: true, overtime: true },
};
const aggregate = { settings: value, increments: [], finalized: [], complaints: [], security: [] };
const encoded = "ID%2Fwith%20space";
interface Case {
  name: string;
  run: () => Promise<unknown>;
  method: string;
  path: string;
  body?: unknown;
  keyed?: boolean;
}
const cases: Case[] = [
  { name: "admin.get", run: () => httpAdapter.admin.get(), method: "GET", path: "/admin" },
  {
    name: "admin.execute settings",
    run: () => httpAdapter.admin.execute({ kind: "settings", value }),
    method: "PUT",
    path: "/admin/settings",
    body: value,
  },
  {
    name: "admin.execute increment",
    run: () =>
      httpAdapter.admin.execute({
        kind: "increment",
        employeeId: "ID/with space",
        amount: 1000,
        effectiveDate: "2026-11-17",
        reason: "Review",
      }),
    method: "POST",
    path: `/admin/employees/${encoded}/increments`,
    body: { amount: 1000, effectiveDate: "2026-11-17", reason: "Review" },
    keyed: true,
  },
  {
    name: "admin.execute finalize",
    run: () => httpAdapter.admin.execute({ kind: "finalize", month: "2026-10" }),
    method: "POST",
    path: "/admin/payroll/2026-10/finalize",
    body: {},
    keyed: true,
  },
  {
    name: "admin.execute public reply",
    run: () =>
      httpAdapter.admin.execute({
        kind: "reply",
        id: "ID/with space",
        body: "Investigating",
        internal: false,
      }),
    method: "POST",
    path: `/admin/complaints/${encoded}/messages`,
    body: { body: "Investigating", internal: false },
  },
  {
    name: "admin.execute internal reply",
    run: () =>
      httpAdapter.admin.execute({ kind: "reply", id: "ID/with space", body: "Private note", internal: true }),
    method: "POST",
    path: `/admin/complaints/${encoded}/messages`,
    body: { body: "Private note", internal: true },
  },
  {
    name: "admin.execute reset2fa",
    run: () =>
      httpAdapter.admin.execute({
        kind: "reset2fa",
        employeeId: "ID/with space",
        reason: "Verified identity",
      }),
    method: "POST",
    path: `/admin/employees/${encoded}/two-factor/reset`,
    body: { reason: "Verified identity" },
    keyed: true,
  },
  {
    name: "settings.get",
    run: () => httpAdapter.settings.get(),
    method: "GET",
    path: "/admin/settings/company",
  },
  {
    name: "salary.breakdown",
    run: () => httpAdapter.salary.breakdown("ID/with space", "2026-11"),
    method: "GET",
    path: `/employees/${encoded}/salary?month=2026-11`,
  },
  {
    name: "calendar.mine",
    run: () => httpAdapter.calendar.mine("2026-11"),
    method: "GET",
    path: "/me/attendance?month=2026-11",
  },
  {
    name: "calendar.list",
    run: () =>
      httpAdapter.calendar.list("2026-11", { departmentId: "dept/1", search: "Rahim Uddin", page: 2 }),
    method: "GET",
    path: "/admin/attendance?departmentId=dept%2F1&search=Rahim+Uddin&page=2&month=2026-11",
  },
  {
    name: "calendar.list default filters",
    run: () => httpAdapter.calendar.list("2026-11"),
    method: "GET",
    path: "/admin/attendance?month=2026-11",
  },
];

beforeEach(() => setCsrfToken("t"));
afterEach(() => vi.unstubAllGlobals());

describe("admin HTTP contract", () => {
  for (const test of cases) {
    it.each(test.method === "POST" ? [200, 201] : [200])(
      `${test.name} returns the contract DTO (%s)`,
      async (status) => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(aggregate), { status }));
        vi.stubGlobal("fetch", fetch);
        await expect(test.run()).resolves.toEqual(aggregate);
        expect(fetch).toHaveBeenCalledTimes(1);
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe(`/api/v1${test.path}`);
        expect(init.method).toBe(test.method);
        expect(init.body === undefined ? undefined : JSON.parse(init.body)).toEqual(test.body);
        expect(init.credentials).toBe("include");
        if (test.keyed) expect(init.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
      },
    );
  }

  it("issues a temporary password through the supplemental endpoint (204)", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    const input = { temporaryPassword: "New@Pass42", reason: "In-person handoff" };
    await expect(setTemporaryPassword("ID/with space", input)).resolves.toBeUndefined();
    expect(fetch.mock.calls[0][0]).toBe(`/api/v1/admin/employees/${encoded}/temporary-password`);
    expect(fetch.mock.calls[0][1].method).toBe("POST");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(input);
  });

  it("maps only salary 404 to null; preserves authorization and server errors", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const status of [404, 403, 500]) {
      fetch.mockResolvedValueOnce(new Response(JSON.stringify({ code: "failure" }), { status }));
      const result = httpAdapter.salary.breakdown("IA-1024", "2026-11");
      if (status === 404) await expect(result).resolves.toBeNull();
      else await expect(result).rejects.toMatchObject({ status, code: "failure" });
    }
  });

  it("preserves the increment idempotency key across a CSRF retry", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "csrf_token_mismatch" }), { status: 419 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: "t2" })))
      .mockResolvedValueOnce(new Response(JSON.stringify(aggregate), { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    await httpAdapter.admin.execute({
      kind: "increment",
      employeeId: "IA-1024",
      amount: 1000,
      effectiveDate: "2026-11-17",
      reason: "Review",
    });
    expect(fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
      fetch.mock.calls[2][1].headers["Idempotency-Key"],
    );
    expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[2][1].body);
  });
});
