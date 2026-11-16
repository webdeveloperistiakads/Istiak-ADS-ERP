import { describe, expect, it } from "vitest";
import { attendanceSeries, dashboardComparisons } from "./dashboard";
import { DEFAULT_SALARY_POLICY } from "@/lib/payroll";
import { initialWork } from "@/lib/api/mock/data/work";
import { employees } from "@/lib/api/mock/data/organization";

describe("dashboard comparisons", () => {
  it("creates real date windows across months without inventing missing records", () => {
    const days = attendanceSeries([], employees, DEFAULT_SALARY_POLICY, "2026-11-10", 30);
    expect(days).toHaveLength(30);
    expect(days[0].date).toBe("2026-10-12");
    expect(days.at(-1)?.date).toBe("2026-11-10");
    expect(days.every((day) => day.records.length === 0)).toBe(true);
  });
  it("compares actual check-ins and late arrivals using the current grace policy", () => {
    const person = employees[0];
    const work = {
      ...initialWork(),
      attendance: [
        { employeeId: person.id, date: "2026-11-09", checkIn: "10:12", status: "late" as const },
        { employeeId: person.id, date: "2026-11-10", checkIn: "10:10", status: "on_time" as const },
      ],
    };
    const result = dashboardComparisons(work, [person], DEFAULT_SALARY_POLICY, "2026-11-10");
    expect(result.trends).toMatchObject({ present: 0, late: -1 });
  });
  it("shows unavailable comparisons when source history is absent", () => {
    const work = {
      ...initialWork(),
      attendance: [],
      overtime: [],
      tasks: [
        {
          id: "legacy",
          employeeId: employees[0].id,
          due: "2026-11-09",
          title: "Task",
          client: "",
          priority: "medium" as const,
          status: "pending" as const,
        },
      ],
    };
    const result = dashboardComparisons(work, employees, DEFAULT_SALARY_POLICY, "2026-11-10");
    expect(result.trends).toEqual({ present: null, late: null, pending: null, overtimeMinutes: null });
    expect(result.taskTotals).toMatchObject({ pending: 1, overdue: 1 });
  });
  it("derives pending changes from creation/completion dates", () => {
    const source = initialWork();
    const task = source.tasks[0];
    const result = dashboardComparisons(
      {
        ...source,
        tasks: [
          { ...task, status: "done", completed: "2026-11-10", createdAt: "2026-11-01T04:00:00Z" },
          { ...task, id: "new", status: "pending", completed: undefined, createdAt: "2026-11-10T04:00:00Z" },
        ],
      },
      employees,
      DEFAULT_SALARY_POLICY,
      "2026-11-10",
    );
    expect(result.trends.pending).toBe(0);
    expect(result.taskTotals.pending).toBe(1);
  });
});
