import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { httpAdapter as api } from "./http-adapter";
import { setCsrfToken } from "./fetcher";

const range = { from: "2026-11-01", to: "2026-11-10" };
const query = "from=2026-11-01&to=2026-11-10";
const meeting = { date: "2026-11-10", title: "Review", startTime: "11:00", endTime: "11:30", note: "Notes" };
const complaint = {
  subject: "Tools",
  category: "Tools & access",
  body: "Need access",
  taggedIds: ["sadia.karim"],
  hideName: true,
};
const draft = {
  date: "2026-11-10",
  done: [{ id: "item-1", text: "Reviewed" }],
  upcoming: [],
  dayNote: "Notes",
};
const periodDraft = {
  editedSummary: [{ id: "totals" as const, heading: "Totals", lines: ["One report"] }],
  reviewed: true,
  acknowledgedIncomplete: true,
};
const result = {
  id: "returned-by-server",
  data: { employee: { id: "IA-1024" } },
  backupCodes: ["ABCD-EFGH"],
};
const encoded = "id%2Fwith%20space";
interface Case {
  name: string;
  run: () => Promise<unknown>;
  method: string;
  path: string;
  body?: unknown;
  keyed?: boolean;
}
const cases: Case[] = [
  { name: "me.get", run: () => api.me.get(), method: "GET", path: "/me" },
  {
    name: "me.execute saveComplaintDraft",
    run: () => api.me.execute({ kind: "saveComplaintDraft", value: complaint }),
    method: "PUT",
    path: "/me/complaint-draft",
    body: complaint,
  },
  {
    name: "me.execute sendComplaint",
    run: () => api.me.execute({ kind: "sendComplaint", value: complaint }),
    method: "POST",
    path: "/me/complaints",
    body: complaint,
    keyed: true,
  },
  {
    name: "me.execute changePassword",
    run: () => api.me.execute({ kind: "changePassword", current: "Old@Pass42", next: "New@Pass42" }),
    method: "POST",
    path: "/me/password",
    body: { current: "Old@Pass42", next: "New@Pass42" },
  },
  {
    name: "me.execute moveAuthenticator",
    run: () => api.me.execute({ kind: "moveAuthenticator" }),
    method: "POST",
    path: "/me/security/authenticator/move",
    body: {},
  },
  {
    name: "me.execute regenerateBackupCodes",
    run: () => api.me.execute({ kind: "regenerateBackupCodes" }),
    method: "POST",
    path: "/me/security/backup-codes/regenerate",
    body: {},
  },
  {
    name: "meetings.mine",
    run: () => api.meetings.mine(range),
    method: "GET",
    path: `/me/meetings?${query}`,
  },
  {
    name: "meetings.save create",
    run: () => api.meetings.save(meeting),
    method: "POST",
    path: "/me/meetings",
    body: meeting,
    keyed: true,
  },
  {
    name: "meetings.save edit",
    run: () => api.meetings.save({ id: "id/with space", ...meeting }),
    method: "PATCH",
    path: `/me/meetings/${encoded}`,
    body: meeting,
  },
  {
    name: "meetings.list",
    run: () => api.meetings.list({ ...range, employeeId: "IA/1024" }),
    method: "GET",
    path: `/admin/meetings?${query}&employeeId=IA%2F1024`,
  },
  { name: "breaks.mine", run: () => api.breaks.mine(range), method: "GET", path: `/me/breaks?${query}` },
  { name: "breaks.active", run: () => api.breaks.active(), method: "GET", path: "/me/breaks/active" },
  {
    name: "breaks.start",
    run: () => api.breaks.start(),
    method: "POST",
    path: "/me/breaks/start",
    body: {},
    keyed: true,
  },
  {
    name: "breaks.stop",
    run: () => api.breaks.stop("id/with space"),
    method: "POST",
    path: `/me/breaks/${encoded}/stop`,
    body: {},
  },
  {
    name: "breaks.listActive",
    run: () => api.breaks.listActive(),
    method: "GET",
    path: "/admin/breaks/active",
  },
  { name: "breaks.list", run: () => api.breaks.list(range), method: "GET", path: `/admin/breaks?${query}` },
  {
    name: "breaks.end",
    run: () => api.breaks.end("id/with space", { reason: "Reviewed" }),
    method: "POST",
    path: `/admin/breaks/${encoded}/end`,
    body: { reason: "Reviewed" },
  },
  {
    name: "complaints.listPublic",
    run: () => api.complaints.listPublic({ filter: "mine", search: "Tools & access", page: 2 }),
    method: "GET",
    path: "/complaints?filter=mine&search=Tools+%26+access&page=2",
  },
  {
    name: "complaints.listPublic defaults",
    run: () => api.complaints.listPublic(),
    method: "GET",
    path: "/complaints",
  },
  {
    name: "complaints.getPublic",
    run: () => api.complaints.getPublic("id/with space"),
    method: "GET",
    path: `/complaints/${encoded}`,
  },
  {
    name: "complaints.mentionAccounts",
    run: () => api.complaints.mentionAccounts(),
    method: "GET",
    path: "/accounts/mentions",
  },
  {
    name: "complaints.setStatus",
    run: () => api.complaints.setStatus("id/with space", { resolution: "resolved", validity: "valid" }),
    method: "PATCH",
    path: `/admin/complaints/${encoded}/status`,
    body: { resolution: "resolved", validity: "valid" },
  },
  {
    name: "reports.dailyDraft",
    run: () => api.reports.dailyDraft("2026-11-10"),
    method: "GET",
    path: "/me/reports/daily/2026-11-10/draft",
  },
  {
    name: "reports.saveDailyDraft",
    run: () => api.reports.saveDailyDraft(draft),
    method: "PUT",
    path: "/me/reports/daily",
    body: draft,
  },
  {
    name: "reports.submitDaily",
    run: () => api.reports.submitDaily("id/with space"),
    method: "POST",
    path: `/me/reports/daily/${encoded}/submit`,
    body: {},
  },
  {
    name: "reports.generatePeriod weekly defaults",
    run: () => api.reports.generatePeriod({ kind: "weekly", from: "2026-11-02" }),
    method: "POST",
    path: "/me/reports/periods/generate",
    body: { kind: "weekly", from: "2026-11-02", regenerate: false },
  },
  {
    name: "reports.generatePeriod monthly regenerate",
    run: () => api.reports.generatePeriod({ kind: "monthly", from: "2026-10-01", regenerate: true }),
    method: "POST",
    path: "/me/reports/periods/generate",
    body: { kind: "monthly", from: "2026-10-01", regenerate: true },
  },
  {
    name: "reports.savePeriodDraft",
    run: () => api.reports.savePeriodDraft("id/with space", periodDraft),
    method: "PUT",
    path: `/me/reports/periods/${encoded}`,
    body: periodDraft,
  },
  {
    name: "reports.submitPeriod",
    run: () => api.reports.submitPeriod("id/with space"),
    method: "POST",
    path: `/me/reports/periods/${encoded}/submit`,
    body: {},
  },
  {
    name: "reports.mine",
    run: () => api.reports.mine({ kind: "daily", ...range, page: 2 }),
    method: "GET",
    path: `/me/reports?kind=daily&${query}&page=2`,
  },
  { name: "reports.mine defaults", run: () => api.reports.mine(), method: "GET", path: "/me/reports" },
  {
    name: "reports.list",
    run: () =>
      api.reports.list({ kind: "weekly", ...range, employeeId: "IA/1024", departmentId: "dept-1", page: 2 }),
    method: "GET",
    path: `/admin/reports?kind=weekly&${query}&employeeId=IA%2F1024&departmentId=dept-1&page=2`,
  },
  { name: "reports.list defaults", run: () => api.reports.list(), method: "GET", path: "/admin/reports" },
  {
    name: "reports.get",
    run: () => api.reports.get("id/with space"),
    method: "GET",
    path: `/reports/${encoded}`,
  },
  {
    name: "productivity.mine",
    run: () => api.productivity.mine({ period: "weekly" }),
    method: "GET",
    path: "/me/productivity?period=weekly",
  },
  {
    name: "productivity.details",
    run: () => api.productivity.details("id/with space", { period: "monthly" }),
    method: "GET",
    path: `/admin/employees/${encoded}/productivity?period=monthly`,
  },
  {
    name: "productivity.leaderboard",
    run: () => api.productivity.leaderboard({ period: "all" }),
    method: "GET",
    path: "/leaderboards/productivity?period=all",
  },
  { name: "shell.status", run: () => api.shell.status(), method: "GET", path: "/admin/shell/status" },
  {
    name: "shell.notifications",
    run: () => api.shell.notifications(),
    method: "GET",
    path: "/notifications",
  },
  {
    name: "shell.markNotificationsRead",
    run: () => api.shell.markNotificationsRead(),
    method: "POST",
    path: "/notifications/read-all",
    body: {},
  },
];

beforeEach(() => setCsrfToken("t"));
afterEach(() => vi.unstubAllGlobals());

describe("employee and shared HTTP contract", () => {
  for (const test of cases) {
    it.each(test.method === "POST" ? [200, 201] : [200])(
      `${test.name} returns the server DTO (%s)`,
      async (status) => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(result), { status }));
        vi.stubGlobal("fetch", fetch);
        await expect(test.run()).resolves.toEqual(result);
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

  it("taskStatus uses the existing task route then wraps a fresh MyData", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "task-1", status: "done" })))
      .mockResolvedValueOnce(new Response(JSON.stringify(result.data)));
    vi.stubGlobal("fetch", fetch);
    await expect(
      api.me.execute({ kind: "taskStatus", id: "id/with space", status: "done" }),
    ).resolves.toEqual({ data: result.data });
    expect(
      fetch.mock.calls.map(([url, init]) => [
        url,
        init.method,
        init.body ? JSON.parse(init.body) : undefined,
      ]),
    ).toEqual([
      [`/api/v1/me/tasks/${encoded}/status`, "PATCH", { status: "done" }],
      ["/api/v1/me", "GET", undefined],
    ]);
  });

  it("taskStatus does not fetch MyData after a failed status write", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ code: "conflict" }), { status: 409 }));
    vi.stubGlobal("fetch", fetch);
    await expect(api.me.execute({ kind: "taskStatus", id: "task-1", status: "done" })).rejects.toMatchObject({
      status: 409,
      code: "conflict",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["moveAuthenticator", "regenerateBackupCodes"] as const)(
    "%s preserves the reauthentication requirement",
    async (kind) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: "forbidden" }), { status: 403 })),
      );
      await expect(api.me.execute({ kind })).rejects.toMatchObject({ status: 403, code: "forbidden" });
    },
  );

  it("active break preserves null", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("null")));
    await expect(api.breaks.active()).resolves.toBeNull();
  });

  it("complaint send keeps one key and body on a CSRF retry; a new intent gets a new key", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "csrf_token_mismatch" }), { status: 419 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: "t2" })))
      .mockImplementation(async () => new Response(JSON.stringify(result), { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    await api.me.execute({ kind: "sendComplaint", value: complaint });
    await api.me.execute({ kind: "sendComplaint", value: complaint });
    expect(fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
      fetch.mock.calls[2][1].headers["Idempotency-Key"],
    );
    expect(fetch.mock.calls[0][1].headers["Idempotency-Key"]).not.toBe(
      fetch.mock.calls[3][1].headers["Idempotency-Key"],
    );
    expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[2][1].body);
  });
});
