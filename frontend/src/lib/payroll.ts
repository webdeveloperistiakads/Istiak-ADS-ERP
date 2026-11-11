import type { PointEntry, SalaryBreakdown, SalaryPolicy, TimeString } from "@/types";

/**
 * Salary, points and late rules (docs/frontend-build-plan.md, section F):
 *   net = base + bonus − point deductions − late deductions
 *   1 point = 100 BDT · 2 late days = 1 day's salary · day rate = base ÷ 30
 *   late = check-in after office start + 10 min grace
 *
 * Frontend preview only. The backend stays authoritative once it exists.
 */
export const DEFAULT_SALARY_POLICY: SalaryPolicy = {
  pointValue: 100,
  latesPerDeduction: 2,
  salaryDayDivisor: 30,
  graceMinutes: 10,
};

export function toMinutes(time: TimeString): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Minutes after office start (negative when early). Grace is not subtracted. */
export function minutesAfterStart(checkIn: TimeString, officeStart: TimeString): number {
  return toMinutes(checkIn) - toMinutes(officeStart);
}

/** Late = strictly after office start + grace (10:10 is on time, 10:11 is late). */
export function isLate(
  checkIn: TimeString,
  officeStart: TimeString,
  graceMinutes = DEFAULT_SALARY_POLICY.graceMinutes,
): boolean {
  return minutesAfterStart(checkIn, officeStart) > graceMinutes;
}

/** One day's salary, unrounded. Round only the final amount. */
export function dayRate(base: number, policy: SalaryPolicy = DEFAULT_SALARY_POLICY): number {
  return base / policy.salaryDayDivisor;
}

export function lateDeductionDays(
  lateDays: number,
  policy: SalaryPolicy = DEFAULT_SALARY_POLICY,
): number {
  return Math.floor(lateDays / policy.latesPerDeduction);
}

/** Late days counted toward the next salary-day cut (e.g. 3 lates → 1 of 2). */
export function latesTowardNextCut(
  lateDays: number,
  policy: SalaryPolicy = DEFAULT_SALARY_POLICY,
): number {
  return lateDays % policy.latesPerDeduction;
}

export function lateDeduction(
  base: number,
  lateDays: number,
  policy: SalaryPolicy = DEFAULT_SALARY_POLICY,
): number {
  return Math.round(lateDeductionDays(lateDays, policy) * dayRate(base, policy));
}

export function pointsToBdt(points: number, policy: SalaryPolicy = DEFAULT_SALARY_POLICY): number {
  return points * policy.pointValue;
}

export function sumPoints(entries: Pick<PointEntry, "points">[]) {
  let earned = 0;
  let deducted = 0;
  for (const { points } of entries) {
    if (points > 0) earned += points;
    else deducted -= points;
  }
  return { earned, deducted, net: earned - deducted };
}

export interface SalaryInput {
  base: number;
  pointsEarned: number;
  /** Positive count of deducted points. */
  pointsDeducted: number;
  lateDays: number;
}

export function calculateSalary(
  input: SalaryInput,
  policy: SalaryPolicy = DEFAULT_SALARY_POLICY,
): SalaryBreakdown {
  const bonus = pointsToBdt(input.pointsEarned, policy);
  const pointDeductions = pointsToBdt(input.pointsDeducted, policy);
  const lateDeductions = lateDeduction(input.base, input.lateDays, policy);
  return {
    base: input.base,
    bonus,
    pointDeductions,
    lateDeductionDays: lateDeductionDays(input.lateDays, policy),
    lateDeductions,
    dayRate: Math.round(dayRate(input.base, policy)),
    net: input.base + bonus - pointDeductions - lateDeductions,
  };
}
