import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { periodRange, aggregateTime } from "@/lib/logic/period-reports";
import { periodReportPdf } from "@/lib/reports/pdf-content";
import { mockAdapter as api } from "./mock-adapter";
import { readPhase8, writePhase8 } from "./phase8-store";
import { expectEmployeeOnly, expectStatus, RAHIM, signIn, stubSession } from "./test-helpers";

beforeEach(stubSession);
afterEach(() => vi.unstubAllGlobals());

describe("period aggregation and review", () => {
  it("uses Monday–Sunday across years and leap calendar months", () => {
    expect(periodRange("weekly", "2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(periodRange("monthly", "2028-02-18")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
  it("checks every new method's access", async () => {
    await expectEmployeeOnly([
      () => api.reports.generatePeriod({ kind: "weekly", from: "2026-11-02" }),
      () =>
        api.reports.savePeriodDraft("foreign", {
          editedSummary: [],
          reviewed: true,
          acknowledgedIncomplete: true,
        }),
      () => api.reports.submitPeriod("foreign"),
    ]);
  });
  it("requires closed periods and at least one source", async () => {
    await signIn("employee");
    await expectStatus(() => api.reports.generatePeriod({ kind: "weekly", from: "2026-11-09" }), 422);
    await expectStatus(() => api.reports.generatePeriod({ kind: "monthly", from: "2026-09-01" }), 422);
  });
  it("aggregates daily reports once, preserves edits, and requires review and missing-coverage acknowledgement", async () => {
    await signIn("employee");
    const draft = await api.reports.generatePeriod({ kind: "weekly", from: "2026-11-02" });
    expect(draft.status).toBe("draft");
    expect(draft.coverage.missingDates).toContain("2026-11-05");
    const sources = readPhase8().dailyReports.filter((r) => draft.sourceReportIds.includes(r.id));
    expect(aggregateTime([...sources, sources[0]])).toEqual(draft.totals);
    expect(new Set(draft.totals.meetings.map((m) => m.id)).size).toBe(draft.totals.meetings.length);
    await expectStatus(() => api.reports.submitPeriod(draft.id), 422);
    const editedSummary = draft.editedSummary.map((s) =>
      s.id === "highlights" ? { ...s, lines: ["Reviewed delivery"] } : s,
    );
    await api.reports.savePeriodDraft(draft.id, {
      editedSummary,
      reviewed: true,
      acknowledgedIncomplete: false,
    });
    expect((await api.reports.generatePeriod({ kind: "weekly", from: draft.from })).editedSummary).toEqual(
      editedSummary,
    );
    await expectStatus(() => api.reports.submitPeriod(draft.id), 422);
    await api.reports.savePeriodDraft(draft.id, {
      editedSummary,
      reviewed: true,
      acknowledgedIncomplete: true,
    });
    const locked = await api.reports.submitPeriod(draft.id);
    expect(await api.reports.submitPeriod(draft.id)).toEqual(locked);
    await expectStatus(
      () =>
        api.reports.savePeriodDraft(draft.id, {
          editedSummary,
          reviewed: false,
          acknowledgedIncomplete: true,
        }),
      409,
    );
    expect(
      periodReportPdf(locked, locked.submittedAt!).sections.find((s) => s.heading === "Highlights")?.lines,
    ).toEqual(["Reviewed delivery"]);
    expect(readPhase8().notices.filter((n) => n.id === `period-submitted:${draft.id}`)).toHaveLength(1);
    expect(readPhase8().notices.some((n) => n.to === RAHIM && n.id.startsWith("period-ready:"))).toBe(true);
  });
  it("detects new sources and regenerates edited drafts with review reset", async () => {
    await signIn("employee");
    const draft = await api.reports.generatePeriod({ kind: "monthly", from: "2026-10-01" });
    await api.reports.savePeriodDraft(draft.id, {
      editedSummary: draft.editedSummary,
      reviewed: true,
      acknowledgedIncomplete: true,
    });
    const data = readPhase8();
    const source = data.dailyReports.find((r) => r.employeeId === RAHIM && r.date === "2026-10-13")!;
    data.dailyReports.push({
      ...source,
      id: `2026-10-14-${RAHIM}`,
      date: "2026-10-14",
      sourceVersion: "new",
    });
    writePhase8(data);
    await expectStatus(() => api.reports.submitPeriod(draft.id), 409);
    const fresh = await api.reports.generatePeriod({ kind: "monthly", from: draft.from, regenerate: true });
    expect(fresh.reviewed).toBe(false);
    expect(fresh.coverage.submitted).toBe(draft.coverage.submitted + 1);
  });
  it("denies foreign IDs and keeps drafts private from admins", async () => {
    await signIn("employee");
    const draft = await api.reports.generatePeriod({ kind: "monthly", from: "2026-10-01" });
    await expectStatus(() => api.reports.submitPeriod("foreign"), 404);
    await expectStatus(
      () =>
        api.reports.savePeriodDraft("foreign", {
          editedSummary: draft.editedSummary,
          reviewed: true,
          acknowledgedIncomplete: true,
        }),
      404,
    );
    await signIn("admin");
    expect((await api.reports.list({ kind: "monthly" })).items).toHaveLength(0);
    await expectStatus(() => api.reports.get(draft.id), 404);
  });
});
