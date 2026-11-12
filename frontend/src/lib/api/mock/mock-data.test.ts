import { describe, expect, it } from "vitest";
import { calculateSalary, isLate, sumPoints } from "@/lib/payroll";
import { employees, monthlySummaries, settings } from "./data/organization";
import { rahimAttendance, rahimPoints } from "./data/rahim";

// Guards the mock numbers against drifting away from the PDF.
describe("mock data agrees with the payroll helpers", () => {
  it("Rahim's point history adds up to +18 / −5", () => {
    expect(sumPoints(rahimPoints)).toEqual({ earned: 18, deducted: 5, net: 13 });
  });

  it("Rahim's late days follow the office start + grace rule", () => {
    const rahim = employees.find((item) => item.id === "IA-1024")!;
    for (const day of rahimAttendance.filter((item) => item.checkIn)) {
      expect(isLate(day.checkIn!, rahim.officeStart, settings.graceMinutes)).toBe(
        day.status === "late",
      );
    }
    expect(rahimAttendance.filter((item) => item.status === "late")).toHaveLength(3);
  });

  it("net pay follows the revised three-late policy", () => {
    const expected: Record<string, number> = {
      "IA-1001": 47400,
      "IA-1007": 49200,
      "IA-1003": 43900,
      "IA-1015": 40800,
      "IA-1002": 40100,
      "IA-1024": 32233,
      "IA-1013": 30900,
      "IA-1019": 26867,
      "IA-1009": 27000,
      "IA-1011": 23800,
    };
    for (const [id, net] of Object.entries(expected)) {
      const employee = employees.find((item) => item.id === id)!;
      const summary = monthlySummaries.find((item) => item.employeeId === id)!;
      expect(calculateSalary({ base: employee.baseSalary, ...summary }, settings).net).toBe(net);
    }
  });
});
