import { describe, expect, it } from "vitest";
import {
  calculateSalary,
  dayRate,
  isLate,
  lateDeduction,
  lateDeductionDays,
  latesTowardNextCut,
  minutesAfterStart,
  pointsToBdt,
  sumPoints,
} from "./payroll";

// Owner-approved three-late policy supersedes the original PDF examples.
describe("salary", () => {
  it("matches Rahim's November breakdown: 32,000 + 1,800 − 500 − 1,067 = 32,233", () => {
    expect(calculateSalary({ base: 32000, pointsEarned: 18, pointsDeducted: 5, lateDays: 3 })).toEqual({
      base: 32000,
      bonus: 1800,
      pointDeductions: 500,
      lateDeductionDays: 1,
      lateDeductions: 1067,
      dayRate: 1067,
      net: 32233,
    });
  });

  it("calculates the revised three-late policy", () => {
    // Farhana: two lates do not complete a salary-day cut.
    expect(calculateSalary({ base: 42000, pointsEarned: 20, pointsDeducted: 1, lateDays: 2 }).net).toBe(
      43900,
    );
    // Imran: four lates complete one cut and leave one late this month.
    expect(calculateSalary({ base: 28000, pointsEarned: 3, pointsDeducted: 5, lateDays: 4 }).net).toBe(26867);
    // Mehedi: 3 lates, base 24,000 → 1 day = 800
    expect(calculateSalary({ base: 24000, pointsEarned: 10, pointsDeducted: 4, lateDays: 3 }).net).toBe(
      23800,
    );
  });

  it("has no late deduction below 3 lates", () => {
    expect(calculateSalary({ base: 38000, pointsEarned: 21, pointsDeducted: 0, lateDays: 1 }).net).toBe(
      40100,
    );
  });
});

describe("day rate and late deduction", () => {
  it("day rate = base ÷ 30", () => {
    expect(dayRate(30000)).toBe(1000);
    expect(Math.round(dayRate(32000))).toBe(1067);
  });

  it("3 lates = 1 day", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => lateDeductionDays(n))).toEqual([0, 0, 0, 1, 1, 1, 2]);
    expect(lateDeduction(32000, 1)).toBe(0);
    expect(lateDeduction(32000, 2)).toBe(0);
    expect(lateDeduction(28000, 6)).toBe(1867);
  });

  it("counts lates toward the next cut (5 lates leave 2 of 3)", () => {
    expect(latesTowardNextCut(5)).toBe(2);
    expect(latesTowardNextCut(6)).toBe(0);
  });

  it("follows a changed policy", () => {
    const policy = { pointValue: 50, latesPerDeduction: 2, salaryDayDivisor: 30, graceMinutes: 5 };
    expect(lateDeductionDays(5, policy)).toBe(2);
    expect(lateDeduction(30000, 6, policy)).toBe(3000);
    expect(pointsToBdt(4, policy)).toBe(200);
  });
});

describe("points", () => {
  it("1 point = 100 BDT, signed", () => {
    expect(pointsToBdt(2)).toBe(200);
    expect(pointsToBdt(-1)).toBe(-100);
  });

  it("splits earned and deducted", () => {
    expect(sumPoints([{ points: 2 }, { points: -1 }, { points: 3 }, { points: -1 }])).toEqual({
      earned: 5,
      deducted: 2,
      net: 3,
    });
  });
});

describe("late check-in", () => {
  it("is late only after office start + 10 min grace", () => {
    expect(isLate("09:52", "10:00")).toBe(false);
    expect(isLate("10:10", "10:00")).toBe(false);
    expect(isLate("10:11", "10:00")).toBe(true);
    expect(isLate("10:12", "10:00")).toBe(true);
  });

  it("uses each person's own office start", () => {
    expect(isLate("09:51", "09:30")).toBe(true); // Mehedi, Late +21m
    expect(isLate("10:58", "11:00")).toBe(false); // Sabbir
    expect(minutesAfterStart("09:51", "09:30")).toBe(21);
    expect(minutesAfterStart("09:52", "10:00")).toBe(-8);
  });

  it("accepts a custom grace", () => {
    expect(isLate("10:06", "10:00", 5)).toBe(true);
  });
});
