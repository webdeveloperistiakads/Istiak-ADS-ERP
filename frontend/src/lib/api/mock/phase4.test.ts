import { describe, it, expect, vi, afterEach } from "vitest";
import {
  attendanceFlags,
  overtimePoints,
  overtimeMinutes,
  previewRules,
  ruleMatches,
  taskCounts,
  filterTasks,
  rankEmployees,
} from "@/lib/logic/work";
import { taskSchema, manualPointsSchema, ruleSchema } from "@/lib/schemas/work";
import { pointsToBdt, lateDeductionDays, latesTowardNextCut } from "@/lib/payroll";
import { initialWork } from "./data/work";
import { employees, monthlySummaries } from "./data/organization";
import { executeWork, readWork } from "./work-store";
afterEach(() => vi.unstubAllGlobals());
describe("attendance flags", () => {
  const employee = {
    ...employees[0],
    officeStart: "10:00",
    officeEnd: "19:00",
    graceMinutes: 10,
  };
  it("treats the grace boundary as on time and reports full minutes late", () => {
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "on_time",
          checkIn: "10:10",
        },
        employee,
      ).late,
    ).toBe(0);
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "on_time",
          checkIn: "10:11",
          checkOut: "18:20",
        },
        employee,
      ),
    ).toMatchObject({
      late: 11,
      early: 40,
      overtime: 0,
      worked: 489,
      noPunch: false,
    });
  });
  it("computes overtime, missing punches and leave without guessing checkout", () => {
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "on_time",
          checkIn: "09:48",
          checkOut: "19:42",
        },
        employee,
      ),
    ).toMatchObject({
      overtime: 42,
      worked: 594,
    });
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "absent",
        },
        employee,
      ).noPunch,
    ).toBe(true);
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "leave",
        },
        employee,
      ).noPunch,
    ).toBe(false);
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "weekly_off",
        },
        employee,
      ).noPunch,
    ).toBe(false);
  });
  it("uses each employee's schedule and custom grace", () => {
    expect(
      attendanceFlags(
        {
          employeeId: employee.id,
          date: "2026-11-09",
          status: "on_time",
          checkIn: "11:06",
        },
        {
          ...employee,
          officeStart: "11:00",
          graceMinutes: 5,
        },
      ).late,
    ).toBe(6);
    expect(lateDeductionDays(3)).toBe(1);
    expect(latesTowardNextCut(3)).toBe(0);
    const data = initialWork();
    for (const summary of monthlySummaries) {
      const e = employees.find((r) => r.id === summary.employeeId)!;
      expect(
        data.attendance.filter((r) => r.employeeId === e.id && attendanceFlags(r, e).late > 0),
      ).toHaveLength(summary.lateDays);
    }
  });
});
describe("approved overtime awards", () => {
  it.each([
    [0, 0],
    [59, 0],
    [60, 1],
    [119, 1],
    [120, 2],
    [180, 3],
    [450, 3],
    [-1, 0],
  ])("awards %i minutes as %i points", (minutes, points) => expect(overtimePoints(minutes)).toBe(points));
  it("combines partial entries and applies the remaining daily cap", () => {
    expect(overtimePoints(40, 30)).toBe(1);
    expect(overtimePoints(150, 120)).toBe(1);
    expect(overtimePoints(60, 180)).toBe(0);
  });
  it("persists decisions once, handles bulk selection, and never awards rejected rows", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    });
    const first = await executeWork({
      kind: "overtime",
      ids: ["OT-1", "OT-1", "OT-3"],
      status: "approved",
    });
    const ids = first.kpiCandidates?.filter((candidate) => candidate.eventId.startsWith("overtime:"));
    expect(ids?.map((candidate) => candidate.proposedPoints)).toEqual([1]);
    expect(first.points.filter((point) => point.overtimeId)).toHaveLength(0);
    await executeWork({
      kind: "overtime",
      ids: ["OT-1"],
      status: "approved",
    });
    await executeWork({
      kind: "overtime",
      ids: ["OT-2"],
      status: "rejected",
    });
    expect(
      readWork().kpiCandidates?.filter((candidate) => candidate.eventId.startsWith("overtime:")),
    ).toHaveLength(1);
    expect(readWork().overtime.find((r) => r.id === "OT-2")).toMatchObject({
      status: "rejected",
      awarded: 0,
    });
  });
});
describe("rules and last-week preview", () => {
  const data = initialWork(),
    rule = data.rules[0],
    event = data.events[0];
  it("matches event, condition, enabled state, department and strict threshold", () => {
    expect(ruleMatches(rule, event, employees)).toBe(true);
    expect(
      ruleMatches(
        {
          ...rule,
          threshold: event.value,
        },
        event,
        employees,
      ),
    ).toBe(false);
    expect(
      ruleMatches(
        {
          ...rule,
          enabled: false,
        },
        event,
        employees,
      ),
    ).toBe(false);
    expect(
      ruleMatches(
        {
          ...rule,
          departmentIds: ["hr-operations"],
        },
        event,
        employees,
      ),
    ).toBe(false);
    expect(
      ruleMatches(
        rule,
        {
          ...event,
          event: "check_out",
        },
        employees,
      ),
    ).toBe(false);
  });
  it("reproduces 13 late matches across 8 people without applying any awards", () => {
    const before = structuredClone(data.points);
    expect(previewRules([rule], data.events, employees)).toMatchObject({
      fires: 13,
      people: 8,
      points: -13,
      salary: -1300,
    });
    expect(data.points).toEqual(before);
  });
  it("deduplicates event IDs, excludes dates outside last week and caps daily points", () => {
    const events = [
      event,
      event,
      {
        ...event,
        id: "second",
      },
      {
        ...event,
        id: "out",
        date: "2026-11-10",
      },
    ];
    expect(previewRules([rule], events, employees)).toMatchObject({
      fires: 1,
      points: -1,
    });
    expect(
      previewRules(
        [
          {
            ...data.rules[7],
            departmentIds: [],
          },
        ],
        [
          {
            ...event,
            event: "overtime_approved",
            condition: "approved_hours",
            value: 9,
          },
        ],
        employees,
      ).points,
    ).toBe(3);
  });
  it("rejects incompatible builder conditions", () => {
    expect(
      ruleSchema.safeParse({
        ...rule,
        event: "check_out",
      }).success,
    ).toBe(false);
    expect(
      ruleSchema.safeParse({
        ...rule,
        points: 0,
      }).success,
    ).toBe(false);
  });
});
describe("manual points and task logic", () => {
  const valid = {
    employeeId: "IA-1024",
    direction: "reward",
    points: 2,
    reason: "Client delivery support",
    notify: true,
  };
  it("requires a nonblank reason up to 200 chars and whole nonzero points", () => {
    expect(manualPointsSchema.safeParse(valid).success).toBe(true);
    for (const patch of [
      {
        reason: " ",
      },
      {
        reason: "x".repeat(201),
      },
      {
        points: 0,
      },
      {
        points: 1.5,
      },
    ])
      expect(
        manualPointsSchema.safeParse({
          ...valid,
          ...patch,
        }).success,
      ).toBe(false);
    expect(
      manualPointsSchema.safeParse({
        ...valid,
        reason: "x".repeat(200),
      }).success,
    ).toBe(true);
    expect(pointsToBdt(2)).toBe(200);
    expect(pointsToBdt(-3)).toBe(-300);
  });
  it("counts every status and combines all task filters", () => {
    const data = initialWork();
    expect(taskCounts(data.tasks)).toEqual({
      pending: 14,
      in_progress: 11,
      done: 9,
      blocked: 4,
    });
    const filters = {
      search: "pixel",
      employeeId: "IA-1024",
      departmentId: "digital-marketing",
      due: "today",
      overdue: false,
    };
    expect(filterTasks(data.tasks, employees, filters)).toHaveLength(1);
    expect(
      filterTasks(data.tasks, employees, {
        ...filters,
        overdue: true,
      }),
    ).toHaveLength(0);
    expect(
      filterTasks(data.tasks, employees, {
        ...filters,
        search: "",
        due: "all",
        employeeId: "all",
        departmentId: "all",
        overdue: true,
      }),
    ).toHaveLength(4);
    expect(
      taskSchema.safeParse({
        title: "",
        client: "test",
        employeeId: "IA-1024",
        due: "2026-02-30",
        priority: "medium",
        status: "pending",
      }).success,
    ).toBe(false);
  });
  it("ranks everyone, includes negative scores and changes period data", () => {
    const data = initialWork();
    expect(rankEmployees(employees, data, "kpi", "monthly")).toHaveLength(27);
    expect(rankEmployees(employees, data, "kpi", "monthly")[0].employee.id).toBe("IA-1001");
    expect(rankEmployees(employees, data, "productivity", "weekly")[0].employee.id).toBe("IA-1002");
    expect(data.overtime.reduce((sum, r) => sum + overtimeMinutes(r), 0)).toBe(2790);
    expect(data.overtime.reduce((sum, r) => sum + r.awarded, 0)).toBe(18);
    const approvedHistory = data.points.filter(
      (p) => p.source.kind === "rule" && p.source.ruleName === "Overtime approved",
    );
    expect(approvedHistory.reduce((sum, r) => sum + r.points, 0)).toBe(18);
  });
  it("saves trimmed manual reasons, notification intent and salary changes for the session", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    });
    const before = initialWork()
      .points.filter((p) => p.employeeId === "IA-1024")
      .reduce((sum, p) => sum + p.points, 0);
    const data = await executeWork(
      {
        kind: "manual",
        idempotencyKey: "phase4-client-file",
        value: {
          employeeId: "IA-1024",
          direction: "deduct",
          points: 2,
          reason: "  Client file issue  ",
          notify: true,
        },
      },
      { username: "sadia.karim", fullName: "Sadia Karim" },
    );
    expect(data.points[0]).toMatchObject({
      points: -2,
      reason: "Client file issue",
      notify: true,
    });
    expect(data.points.filter((p) => p.employeeId === "IA-1024").reduce((sum, p) => sum + p.points, 0)).toBe(
      before - 2,
    );
  });
});
