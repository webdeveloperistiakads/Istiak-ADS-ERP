import { afterEach, describe, expect, it, vi } from "vitest";
import { lateGroups, lateRecords, payrollRows } from "@/lib/logic/admin-c";
import { lateWarning } from "@/lib/logic/me";
import { DEFAULT_SALARY_POLICY, lateDeduction } from "@/lib/payroll";
import { settingsSchema } from "@/lib/schemas/admin-c";
import type { AttendanceRecord } from "@/types";
import { readAdmin, writeAdmin } from "./admin-c-store";
import { initialAdmin } from "./data/admin-c";
import { employees } from "./data/organization";
import { initialWork } from "./data/work";

const rahim = employees.find((employee) => employee.id === "IA-1024")!;

function session() {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  return values;
}

afterEach(() => vi.unstubAllGlobals());

describe("Phase 8 monthly late policy", () => {
  it.each([
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 1067],
    [5, 1067],
    [6, 2133],
  ])("%i late dates cost %i BDT at base 32,000", (count, expected) => {
    expect(lateDeduction(32000, count)).toBe(expected);
  });

  it("does not carry a remainder into another month or year", () => {
    const records: AttendanceRecord[] = [
      { employeeId: rahim.id, date: "2026-12-30", checkIn: "10:11", status: "late" },
      { employeeId: rahim.id, date: "2026-12-31", checkIn: "10:12", status: "late" },
      { employeeId: rahim.id, date: "2027-01-02", checkIn: "10:13", status: "late" },
    ];
    const december = lateRecords(records, rahim, "2026-12", DEFAULT_SALARY_POLICY);
    const january = lateRecords(records, rahim, "2027-01", DEFAULT_SALARY_POLICY);
    expect(lateWarning(december.length, DEFAULT_SALARY_POLICY).toward).toBe(2);
    expect(lateWarning(january.length, DEFAULT_SALARY_POLICY)).toMatchObject({ toward: 1, daysCut: 0 });
  });

  it("counts unique eligible dates and respects the grace boundary", () => {
    const records: AttendanceRecord[] = [
      { employeeId: rahim.id, date: "2026-11-01", checkIn: "10:11", status: "late" },
      { employeeId: rahim.id, date: "2026-11-01", checkIn: "10:12", status: "late" },
      { employeeId: rahim.id, date: "2026-11-02", checkIn: "10:10", status: "on_time" },
      { employeeId: rahim.id, date: "2026-11-03", checkIn: "10:30", status: "leave" },
      { employeeId: rahim.id, date: "2026-11-04", checkIn: "10:30", status: "weekly_off" },
    ];
    expect(lateRecords(records, rahim, "2026-11", DEFAULT_SALARY_POLICY).map((row) => row.date)).toEqual([
      "2026-11-01",
    ]);
  });

  it("groups six lates into two cuts with a single rounded total", () => {
    const records: AttendanceRecord[] = Array.from({ length: 6 }, (_, index) => ({
      employeeId: rahim.id,
      date: `2026-11-${String(index + 1).padStart(2, "0")}`,
      status: "late",
      checkIn: "10:11",
    }));
    const groups = lateGroups(records, 32000, DEFAULT_SALARY_POLICY);
    expect(groups.map((group) => group.amount)).toEqual([1067, 1066]);
    expect(groups.reduce((total, group) => total + group.amount, 0)).toBe(2133);
  });

  it("allows thresholds 1–31 but refuses divisor changes", () => {
    for (const threshold of [1, 3, 31]) {
      expect(
        settingsSchema.safeParse({ ...initialAdmin().settings, latesPerDeduction: threshold }).success,
      ).toBe(true);
    }
    for (const patch of [{ latesPerDeduction: 0 }, { latesPerDeduction: 32 }, { salaryDayDivisor: 26 }]) {
      expect(settingsSchema.safeParse({ ...initialAdmin().settings, ...patch }).success).toBe(false);
    }
  });

  it("migrates the old default once and preserves subsequent custom values and snapshots", () => {
    session();
    const old = initialAdmin();
    old.settings.latesPerDeduction = 2;
    old.settings.salaryDayDivisor = 26;
    const work = initialWork();
    old.finalized = [
      {
        month: "2026-10",
        rows: payrollRows(employees, work, old, "2026-10"),
        policy: { ...old.settings },
        points: work.points,
        attendance: work.attendance,
      },
    ];
    writeAdmin(old);
    const migrated = readAdmin();
    expect(migrated.settings).toMatchObject({ latesPerDeduction: 3, salaryDayDivisor: 30 });
    expect(migrated.finalized).toEqual(old.finalized);
    migrated.settings.latesPerDeduction = 2;
    writeAdmin(migrated);
    expect(readAdmin().settings.latesPerDeduction).toBe(2);
  });

  it("keeps a pre-migration customized threshold", () => {
    session();
    const old = initialAdmin();
    old.settings.latesPerDeduction = 5;
    writeAdmin(old);
    expect(readAdmin().settings.latesPerDeduction).toBe(5);
  });
});
