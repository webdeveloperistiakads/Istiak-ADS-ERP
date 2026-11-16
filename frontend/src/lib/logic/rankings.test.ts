import { describe, expect, it } from "vitest";
import { rankKpi } from "./rankings";
import { employees } from "@/lib/api/mock/data/organization";
import type { PointEntry } from "@/types";

const people = employees.slice(0, 3);
const point = (employeeId: string, date: string, points: number): PointEntry => ({
  id: `${employeeId}:${date}`,
  employeeId,
  date,
  points,
  reason: "Recorded award",
  source: { kind: "manual", by: "Admin" },
});

describe("ledger-derived KPI ranks", () => {
  it("compares current and previous calendar-month totals", () => {
    const ledger = [
      point(people[0].id, "2026-10-01", 5),
      point(people[1].id, "2026-10-02", 10),
      point(people[0].id, "2026-11-01", 20),
      point(people[1].id, "2026-11-02", 5),
    ];
    const rows = rankKpi(people, ledger, "monthly", "2026-11-10");
    expect(rows[0]).toMatchObject({ value: 20, rank: 1, previousRank: 2 });
    expect(rows[1]).toMatchObject({ value: 5, rank: 2, previousRank: 1 });
  });
  it("uses Monday-Sunday weeks and stable competition ties", () => {
    const ledger = [
      point(people[0].id, "2026-11-08", 99),
      point(people[0].id, "2026-11-09", 5),
      point(people[1].id, "2026-11-10", 5),
    ];
    const rows = rankKpi(people, ledger, "weekly", "2026-11-10");
    expect(rows.map((r) => r.value)).toEqual([5, 5, 0]);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3]);
    expect(rows[0].employee.fullName.localeCompare(rows[1].employee.fullName)).toBeLessThan(0);
  });
  it("does not invent previous ranks without history or for all-time", () => {
    const ledger = [point(people[0].id, "2026-11-01", 5)];
    expect(rankKpi(people, ledger, "monthly", "2026-11-10").every((r) => r.previousRank === undefined)).toBe(
      true,
    );
    expect(rankKpi(people, ledger, "all", "2026-11-10").every((r) => r.previousRank === undefined)).toBe(
      true,
    );
  });
});
