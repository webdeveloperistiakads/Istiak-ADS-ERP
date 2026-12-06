import { t } from "@/lib/i18n";
import type {
  SalaryChange,
  SalaryChangeInput,
  SalaryChangeType,
  SalaryIncrement,
} from "@/lib/api/admin-c-types";

/**
 * Salary history, same rules as the server (backend/payroll/salary_history.py):
 *   initial     the starting salary (absolute); exactly one, and first
 *   increment   a raise (amount added)        decrement  a cut (amount taken off)
 *   correction  the salary is set to `amount` from the month
 * A month's salary is the running result of every entry effective on or before it.
 */
export const MAX_SALARY = 10_000_000;

const order = (a: SalaryChange, b: SalaryChange) =>
  a.effectiveMonth.localeCompare(b.effectiveMonth) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** One employee's changes in effect order, with the running old/new filled in. */
export function changesFor(history: SalaryChange[], employeeId: string): SalaryChange[] {
  let running = 0;
  return history
    .filter((item) => item.employeeId === employeeId)
    .sort(order)
    .map((item) => {
      const old = running;
      running =
        item.changeType === "increment"
          ? old + item.amount
          : item.changeType === "decrement"
            ? old - item.amount
            : item.amount;
      return { ...item, oldAmount: old, newAmount: running };
    });
}

/** The salary in force in `month`; 0 before the first entry. */
export function salaryAtMonth(changes: SalaryChange[], month: string): number {
  let current = 0;
  for (const item of changes) if (item.effectiveMonth <= month) current = item.newAmount;
  return current;
}

export const hasHistory = (history: SalaryChange[], employeeId: string) =>
  history.some((item) => item.employeeId === employeeId);

/** "+3,000, +12%" style numbers for the live preview. */
export function changeDelta(from: number, to: number) {
  const delta = to - from;
  return { delta, percent: from > 0 ? Math.round((delta / from) * 1000) / 10 : null };
}

type Field = "amount" | "changeType" | "effectiveMonth" | "reason";

/** Check a whole in-order chain (after the proposed change). First problem per field wins. */
export function chainErrors(entries: SalaryChange[], joiningMonth: string): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  let running = 0;
  entries.forEach((item, index) => {
    const old = running;
    running =
      item.changeType === "increment" ? old + item.amount : item.changeType === "decrement" ? old - item.amount : item.amount;
    if (!Number.isInteger(item.amount) || item.amount > MAX_SALARY) errors.amount ??= t("salaryEdit.err.amount");
    if (item.changeType !== "correction" && item.amount <= 0) errors.amount ??= t("salaryEdit.err.positive");
    if (item.changeType === "correction" && running === old) errors.amount ??= t("salaryEdit.err.same");
    if (running < 0) errors.amount ??= t("salaryEdit.err.negative");
    if (index === 0 && item.changeType !== "initial") errors.changeType ??= t("salaryEdit.err.setFirst");
    if (index > 0 && item.changeType === "initial") errors.changeType ??= t("salaryEdit.err.initialOnce");
    if (item.effectiveMonth < joiningMonth) errors.effectiveMonth ??= t("salaryEdit.err.joined");
    if (item.changeType !== "initial" && !item.reason.trim()) errors.reason ??= t("salaryEdit.err.reason");
  });
  return errors;
}

/** The entry for one proposed change, ready to drop into a chain. */
export function draftEntry(employeeId: string, input: SalaryChangeInput, id = "draft", createdAt = "9999"): SalaryChange {
  return {
    id,
    employeeId,
    amount: input.amount,
    changeType: input.changeType,
    effectiveMonth: input.effectiveMonth,
    reason: input.reason,
    oldAmount: 0,
    newAmount: 0,
    createdAt,
  };
}

/** Old legacy base + increments become history entries (base > 0: initial at joining; else the first increment is the start). */
export function convertLegacy(
  employee: { id: string; baseSalary: number; joiningDate?: string },
  increments: SalaryIncrement[],
  by: string,
  today: string,
): SalaryChange[] {
  const own = increments
    .filter((item) => item.employeeId === employee.id)
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  // For a legacy employee `baseSalary` already includes increments dated up to today.
  const startBase =
    employee.baseSalary - own.filter((item) => item.effectiveDate <= today).reduce((sum, i) => sum + i.amount, 0);
  const make = (index: number, kind: SalaryChangeType, amount: number, month: string, reason: string): SalaryChange => ({
    id: `SC-${employee.id}-${index}`,
    employeeId: employee.id,
    amount,
    changeType: kind,
    effectiveMonth: month,
    reason,
    oldAmount: 0,
    newAmount: 0,
    createdAt: `0000-${String(index).padStart(4, "0")}`,
    changedBy: by,
  });
  const out: SalaryChange[] = [];
  let rest = own;
  if (startBase > 0) {
    out.push(make(0, "initial", startBase, (employee.joiningDate ?? "2000-01").slice(0, 7), ""));
  } else if (own.length) {
    out.push(make(0, "initial", own[0].amount, own[0].effectiveDate.slice(0, 7), t("salaryEdit.legacyStart")));
    rest = own.slice(1);
  }
  rest.forEach((item, index) =>
    out.push(make(index + 1, "increment", item.amount, item.effectiveDate.slice(0, 7), item.reason)),
  );
  return out;
}
