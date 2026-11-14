import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { mockAdapter as api } from "./mock-adapter";
import { readWork, writeWork } from "./work-store";
import { readAdmin, writeAdmin } from "./admin-c-store";
import { readPeople } from "./store";
import { rankEmployees } from "@/lib/logic/work";
import { operationalEvents, queueAutomaticEvent } from "@/lib/logic/kpi";
import { sumPoints } from "@/lib/payroll";
import type { WorkData, MockEvent } from "../work-types";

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

async function login(admin = true) {
  await api.auth.login(admin ? "sadia.karim" : "rahim.uddin", admin ? "Glass@Sky7" : "Ember@Field9");
  await api.auth.verifyCode("739184");
}

describe("KPI approval access", () => {
  it.each([() => api.kpi.candidates(), () => api.kpi.decide("unknown", { status: "approved" })])(
    "admin method requires admin with correct 401/403",
    async (method) => {
      await expect(method()).rejects.toMatchObject({ status: 401 });
      await login(false);
      await expect(method()).rejects.toMatchObject({ status: 403 });
    },
  );

  it("mine refuses signed-out/admin sessions and returns only own proposals", async () => {
    await expect(api.kpi.mine()).rejects.toMatchObject({ status: 401 });
    await login();
    await expect(api.kpi.mine()).rejects.toMatchObject({ status: 403 });
    await api.auth.logout();
    await login(false);
    expect((await api.kpi.mine()).every((candidate) => candidate.employeeId === "IA-1024")).toBe(true);
  });
});

describe("KPI review and applied ledger", () => {
  it("pending +/- affect neither ledger, salary nor ranking; approval applies exactly once", async () => {
    await login();
    const work = readWork();
    const beforeSalary = (await api.salary.breakdown("IA-1024", "2026-11"))!;
    const value = (data: WorkData) =>
      rankEmployees(readPeople().employees, data, "kpi", "monthly").find(
        (row) => row.employee.id === "IA-1024",
      )!.value;
    const beforeRank = value(work);
    expect(
      work.kpiCandidates
        ?.filter((candidate) => candidate.status === "pending")
        .map((candidate) => candidate.proposedPoints),
    ).toEqual([2, -1]);
    expect(sumPoints(work.points.filter((point) => point.employeeId === "IA-1024")).net).toBe(13);
    await Promise.all([
      api.kpi.decide("demo-kpi-positive", { status: "approved" }),
      api.kpi.decide("demo-kpi-positive", { status: "approved" }),
    ]);
    expect(readWork().points.filter((point) => point.candidateId === "demo-kpi-positive")).toHaveLength(1);
    expect((await api.salary.breakdown("IA-1024", "2026-11"))!.net).toBe(beforeSalary.net + 200);
    expect(value(readWork())).toBe(beforeRank + 2);
    await api.kpi.decide("demo-kpi-negative", { status: "rejected", reason: "Scanner flag was incorrect" });
    expect(readWork().points.some((point) => point.candidateId === "demo-kpi-negative")).toBe(false);
    expect((await api.salary.breakdown("IA-1024", "2026-11"))!.net).toBe(beforeSalary.net + 200);
  });

  it("requires rejection reason, keeps audit and refuses contrary terminal decisions", async () => {
    await login();
    await expect(
      api.kpi.decide("demo-kpi-negative", { status: "rejected", reason: " " }),
    ).rejects.toMatchObject({ status: 422 });
    const decision = await api.kpi.decide("demo-kpi-negative", {
      status: "approved",
      reason: "Checked raw time",
    });
    expect(decision).toMatchObject({
      decidedBy: "sadia.karim",
      decisionReason: "Checked raw time",
      proposedPoints: -1,
    });
    expect(readWork().points[0].points).toBe(-1);
    await expect(
      api.kpi.decide(decision.id, { status: "rejected", reason: "Changed mind" }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(api.kpi.decide("missing", { status: "approved" })).rejects.toMatchObject({ status: 404 });
  });

  it("preserves historical applied points with approved audit", async () => {
    await login();
    const ledger = readWork().points.filter((point) => point.source.kind === "rule");
    const candidates = await api.kpi.candidates({ status: "approved" });
    for (const point of ledger) {
      expect(candidates.find((candidate) => candidate.appliedEntryId === point.id)).toMatchObject({
        status: "approved",
        proposedPoints: point.points,
        decidedBy: "legacy-migration",
      });
    }
    expect(sumPoints(ledger).net).toBeGreaterThan(0);
  });

  it("queues task completion once, snapshots rules and never revives rejection", async () => {
    await login(false);
    const task = await api.tasks.create({
      title: "KPI task",
      bucket: "upcoming",
      due: "2026-11-15",
      priority: "medium",
    });
    await api.tasks.setStatus(task.id, "done");
    const proposal = (await api.kpi.mine()).find(
      (candidate) => candidate.eventId === `task-completed:${task.id}`,
    )!;
    expect(proposal).toMatchObject({
      status: "pending",
      proposedPoints: 2,
      ruleName: "Task done early",
      ruleVersion: "1",
    });
    await api.auth.logout();
    await login();
    await api.kpi.decide(proposal.id, { status: "rejected", reason: "Duplicate delivery" });
    const rule = readWork().rules.find((item) => item.id === "R4")!;
    await api.work.execute({ kind: "rule", value: { ...rule, name: "New early rule", points: 3 } });
    await api.auth.logout();
    await login(false);
    await api.tasks.setStatus(task.id, "pending");
    await api.tasks.setStatus(task.id, "done");
    const matches = (await api.kpi.mine()).filter((candidate) => candidate.eventId === proposal.eventId);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ ruleName: "Task done early", proposedPoints: 2, status: "rejected" });
  });

  it("overtime time approval creates pending KPI, not an award", async () => {
    await login();
    const before = sumPoints(readWork().points).net;
    await api.work.execute({ kind: "overtime", ids: ["OT-1"], status: "approved" });
    expect(sumPoints(readWork().points).net).toBe(before);
    expect(readWork().overtime.find((entry) => entry.id === "OT-1")?.awarded).toBe(0);
    const proposal = (await api.kpi.candidates()).find((candidate) => candidate.eventId === "overtime:OT-1")!;
    expect(proposal.status).toBe("pending");
    await api.kpi.decide(proposal.id, { status: "approved" });
    expect(sumPoints(readWork().points).net).toBe(before + proposal.proposedPoints);
    expect(readWork().overtime.find((entry) => entry.id === "OT-1")?.awarded).toBe(proposal.proposedPoints);
  });

  it("refuses approval in finalized month while allowing rejection", async () => {
    await login();
    const data = readWork();
    const closed = {
      ...data.kpiCandidates![0],
      id: "closed-proposal",
      status: "pending" as const,
      eventDate: "2026-10-09",
    };
    data.kpiCandidates!.push(closed);
    writeWork(data);
    const admin = readAdmin();
    admin.finalized.push({
      month: "2026-10",
      rows: [],
      policy: { ...admin.settings },
      points: [],
      attendance: [],
    });
    writeAdmin(admin);
    await expect(api.kpi.decide(closed.id, { status: "approved" })).rejects.toMatchObject({ status: 409 });
    expect(
      (await api.kpi.decide(closed.id, { status: "rejected", reason: "Use current-month correction" }))
        .status,
    ).toBe("rejected");
  });

  it("sends each decision once, only to its employee", async () => {
    await login();
    await api.kpi.decide("demo-kpi-positive", { status: "approved" });
    await api.kpi.decide("demo-kpi-positive", { status: "approved" });
    expect(
      (await api.shell.notifications()).some((item) => item.id === "kpi-decision:demo-kpi-positive"),
    ).toBe(false);
    await api.auth.logout();
    await login(false);
    expect(
      (await api.shell.notifications()).filter((item) => item.id === "kpi-decision:demo-kpi-positive"),
    ).toHaveLength(1);
  });

  it("existing report submission proposes points without applying them", async () => {
    await login(false);
    const before = sumPoints(readWork().points).net;
    const draft = await api.reports.saveDailyDraft({
      date: "2026-11-10",
      done: [],
      upcoming: [],
      dayNote: "Campaign completed",
    });
    await api.reports.submitDaily(draft.id);
    const proposal = (await api.kpi.mine()).find(
      (item) => item.eventId === "report-submitted:2026-11-10-IA-1024",
    );
    expect(proposal).toMatchObject({ status: "pending", proposedPoints: 1 });
    expect(sumPoints(readWork().points).net).toBe(before);
  });

  it("rolls back report submission if the second store write fails", async () => {
    await login(false);
    const draft = await api.reports.saveDailyDraft({
      date: "2026-11-10",
      done: [],
      upcoming: [],
      dayNote: "Campaign completed",
    });
    const write = window.sessionStorage.setItem.bind(window.sessionStorage);
    let count = 0;
    vi.spyOn(window.sessionStorage, "setItem").mockImplementation((key: string, value: string) => {
      count++;
      if (count === 2) throw new Error("Storage full");
      write(key, value);
    });
    await expect(api.reports.submitDaily(draft.id)).rejects.toMatchObject({ code: "storage" });
    vi.restoreAllMocks();
    expect((await api.reports.dailyDraft("2026-11-10")).status).toBe("draft");
    expect((await api.kpi.mine()).some((item) => item.eventId.startsWith("report-submitted:"))).toBe(false);
  });

  it("does not mutate ledger during event evaluation and enforces rule daily cap", () => {
    const data = readWork();
    const before = structuredClone(data.points);
    for (let index = 0; index < 10; index++) {
      const event: MockEvent = {
        id: `new-task:${index}`,
        employeeId: "IA-1001",
        date: "2026-11-10",
        event: "task_completed",
        condition: "hours_early",
        value: 72,
      };
      queueAutomaticEvent(data, event, readPeople().employees);
      queueAutomaticEvent(data, event, readPeople().employees);
    }
    const pending = data.kpiCandidates!.filter((candidate) => candidate.eventId.startsWith("new-task:"));
    expect(pending.reduce((sum, candidate) => sum + candidate.proposedPoints, 0)).toBe(6);
    expect(data.points).toEqual(before);
  });

  it("operational evaluation excludes PL/off days and sync never reapplies historical events", async () => {
    const work = readWork();
    const events = operationalEvents(work, readPeople().employees, []);
    for (const record of work.attendance.filter(
      (row) => row.status === "leave" || row.status === "weekly_off",
    )) {
      expect(
        events.some(
          (event) =>
            event.employeeId === record.employeeId &&
            event.date === record.date &&
            event.event === "report_missing",
        ),
      ).toBe(false);
    }
    await login();
    const points = structuredClone(readWork().points);
    await api.work.execute({ kind: "sync" });
    await api.work.execute({ kind: "sync" });
    expect(readWork().points).toEqual(points);
  });
});
