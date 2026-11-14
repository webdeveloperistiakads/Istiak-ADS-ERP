import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { competitionRanks, reportItemCounts, scoreDay, scorePeriod } from "@/lib/logic/productivity";
import type { ProductivityInputs } from "../phase8-types";
import { mockAdapter as api } from "./mock-adapter";
import { productivityDetails } from "./productivity-store";
import { readPhase8 } from "./phase8-store";
import { readPeople, writePeople } from "./store";
import { timeTotals, dhakaInstant, buildTimeSnapshot } from "@/lib/logic/time";
import {
  expectAdminOnly,
  expectEmployeeOnly,
  expectSignedIn,
  expectStatus,
  OTHER,
  RAHIM,
  signIn,
  stubSession,
} from "./test-helpers";

const example: ProductivityInputs = {
  date: "2026-11-09",
  scheduledSeconds: 28800,
  workingSeconds: 27000,
  breakSeconds: 1800,
  meetingSeconds: 1800,
  approvedOvertimeSeconds: 0,
  doneCount: 5,
  upcomingCount: 3,
  reportSubmitted: true,
};
beforeEach(stubSession);
afterEach(() => vi.unstubAllGlobals());

describe("productivity formula v1", () => {
  it("matches the specification's example of 87", () => {
    expect(scoreDay(example).score).toBe(87);
  });
  it("clamps components, caps overtime, and refuses ineligible schedules", () => {
    const max = scoreDay({ ...example, workingSeconds: 100000, approvedOvertimeSeconds: 100000 });
    expect(max.score).toBeLessThanOrEqual(100);
    expect(max.components.overtimeContribution).toBe(1);
    expect(scoreDay({ ...example, scheduledSeconds: 0 }).score).toBeNull();
    expect(
      scoreDay({
        ...example,
        workingSeconds: -5,
        breakSeconds: -9,
        meetingSeconds: -3,
        approvedOvertimeSeconds: -7,
        reportSubmitted: false,
      }).score,
    ).toBe(0);
  });
  it("gives no report credit without a submitted daily and limits meeting-heavy days", () => {
    expect(scoreDay({ ...example, reportSubmitted: false }).components.reportQuality).toBe(0);
    expect(scoreDay({ ...example, meetingSeconds: 27000 }).components.meetingBalance).toBeCloseTo(0.4);
    expect(scoreDay({ ...example, meetingSeconds: 0 }).components.meetingBalance).toBe(0.5);
    expect(scoreDay({ ...example, approvedOvertimeSeconds: 3600 }).components.workCoverage).toBeCloseTo(
      23400 / 28800,
    );
  });
  it("keeps missing evidence in the denominator and no-eligible periods unranked", () => {
    const missing = {
      ...example,
      date: "2026-11-08",
      workingSeconds: 0,
      breakSeconds: 0,
      meetingSeconds: 0,
      reportSubmitted: false,
    };
    const result = scorePeriod(RAHIM, { from: "2026-11-08", to: "2026-11-09" }, [example, missing]);
    expect(result.score).toBe(44);
    expect(result.coverage).toBe(0.5);
    expect(result.eligibleDays).toBe(2);
    expect(scorePeriod(RAHIM, { from: "2026-11-08", to: "2026-11-09" }, []).score).toBeNull();
  });
  it("deduplicates task references and case/whitespace-equivalent free text", () => {
    const source = readPhase8().dailyReports.find((r) => r.employeeId === RAHIM)!;
    const report = {
      ...source,
      done: [
        { id: "a", text: "Task", taskId: "T" },
        { id: "b", text: "Task", taskId: "T" },
        { id: "c", text: " Finished   banner " },
        { id: "d", text: "finished banner" },
      ],
      upcoming: [
        { id: "e", text: " Follow UP ", taskId: "NEXT" },
        { id: "f", text: "follow up" },
      ],
    };
    expect(
      reportItemCounts(report, [
        {
          id: "T",
          employeeId: RAHIM,
          title: "Task",
          client: "",
          status: "done",
          due: report.date,
          completed: report.date,
          priority: "medium",
        },
      ]),
    ).toEqual({ doneCount: 2, upcomingCount: 1 });
  });
  it("uses stable competition ranks and keeps null scores unranked", () => {
    const rows = competitionRanks([
      { employee: { id: "b", fullName: "Beta" }, score: 80 },
      { employee: { id: "a", fullName: "Alpha" }, score: 80 },
      { employee: { id: "c", fullName: "Gamma" }, score: 70 },
      { employee: { id: "d", fullName: "Delta" }, score: null },
    ]);
    expect(rows.map((r) => [r.employee.id, r.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
      ["d", null],
    ]);
  });
  it("subtracts overlapping breaks once from work, meetings and approved overtime, including overnight sources", () => {
    const date = "2026-11-09";
    const startedAt = dhakaInstant(date, "18:30");
    const endedAt = dhakaInstant(date, "19:00");
    const breaks = [{ id: "B", employeeId: RAHIM, startedAt, endedAt, version: 1 }];
    const meetings = [
      {
        id: "M",
        employeeId: RAHIM,
        date,
        title: "Overlap",
        startAt: startedAt,
        endAt: endedAt,
        createdAt: startedAt,
        updatedAt: startedAt,
      },
    ];
    const result = timeTotals({
      date,
      record: { date, checkIn: "10:00", checkOut: "20:00" },
      breaks,
      meetings,
      now: dhakaInstant(date, "21:00"),
      approvedOvertimeWindows: [[Date.parse(dhakaInstant(date, "18:00")), Date.parse(endedAt)]],
    });
    expect(result).toMatchObject({ workingSeconds: 34200, meetingSeconds: 0, approvedOvertimeSeconds: 1800 });
    const overnight = {
      ...breaks[0],
      startedAt: dhakaInstant("2026-11-08", "23:00"),
      endedAt: dhakaInstant(date, "10:30"),
    };
    expect(
      buildTimeSnapshot({
        date,
        record: { date, checkIn: "10:00", checkOut: "18:00" },
        breaks: [overnight],
        meetings: [],
        now: dhakaInstant(date, "21:00"),
      }).breakSeconds,
    ).toBe(1800);
  });
});

describe("productivity access and sources", () => {
  it("checks all new methods", async () => {
    await expectEmployeeOnly([() => api.productivity.mine({ period: "weekly" })]);
    await expectAdminOnly([() => api.productivity.details(RAHIM, { period: "weekly" })]);
    await expectSignedIn([() => api.productivity.leaderboard({ period: "monthly" })]);
  });
  it("returns only own inputs and public leaderboard projections", async () => {
    await signIn("employee");
    const mine = await api.productivity.mine({ period: "monthly" });
    expect(mine.employeeId).toBe(RAHIM);
    expect(mine.inputs.every((i) => i.date < "2026-11-10")).toBe(true);
    const rows = await api.productivity.leaderboard({ period: "monthly" });
    expect(rows.length).toBe(27);
    expect(Object.keys(rows[0]).sort()).toEqual(["coverage", "employee", "previousRank", "rank", "score"]);
    expect(Object.keys(rows[0].employee).sort()).toEqual(["avatarTone", "departmentId", "fullName", "id"]);
    await expectStatus(() => api.productivity.details(OTHER, { period: "monthly" }), 403);
    await signIn("admin");
    expect(await api.productivity.details(RAHIM, { period: "monthly" })).toEqual(mine);
    await expectStatus(() => api.productivity.details("missing", { period: "monthly" }), 404);
  });
  it("excludes Off, PL and pre-joining dates, and ignores all manual KPI adjustments", async () => {
    await signIn("admin");
    const before = await api.productivity.details(RAHIM, { period: "monthly" });
    expect(before.inputs.some((i) => i.date === "2026-11-08")).toBe(false);
    expect(before.inputs.some((i) => i.date === "2026-11-06")).toBe(false);
    await api.work.execute({
      kind: "manual",
      idempotencyKey: "score-independent",
      value: {
        employeeId: RAHIM,
        direction: "reward",
        points: 100,
        reason: "Score independence",
        notify: false,
      },
    });
    expect(await api.productivity.details(RAHIM, { period: "monthly" })).toEqual(before);
    const people = readPeople();
    people.employees.find((e) => e.id === RAHIM)!.joiningDate = "2026-11-09";
    writePeople(people);
    expect(productivityDetails(RAHIM, { period: "monthly" }).eligibleDays).toBe(1);
  });
  it("retains submitted schedule and item-count snapshots after later schedule edits", async () => {
    await signIn("employee");
    const draft = await api.reports.saveDailyDraft({
      date: "2026-11-05",
      done: [{ id: "free", text: "Delivered banner" }],
      upcoming: [{ id: "next", text: "Review results" }],
      dayNote: "",
    });
    const report = await api.reports.submitDaily(draft.id);
    const before = (await api.productivity.mine({ period: "monthly" })).inputs.find(
      (i) => i.date === report.date,
    )!;
    expect(report.productivitySnapshot).toMatchObject({ doneCount: 1, upcomingCount: 1 });
    const people = readPeople();
    people.employees.find((e) => e.id === RAHIM)!.workingHours = 1;
    writePeople(people);
    expect(
      (await api.productivity.mine({ period: "monthly" })).inputs.find((i) => i.date === report.date),
    ).toEqual(before);
  });
});
