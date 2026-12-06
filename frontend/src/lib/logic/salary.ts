import { t } from "@/lib/i18n";
import type { SalaryChange, SalaryChangeInput } from "@/lib/api/admin-c-types";

const order = (a: SalaryChange, b: SalaryChange) =>
  a.effectiveMonth.localeCompare(b.effectiveMonth) || a.createdAt.localeCompare(b.createdAt);

/** One employee's changes, oldest first (by effective month, then when they were saved). */
export function changesFor(history: SalaryChange[], employeeId: string): SalaryChange[] {
  return history.filter((item) => item.employeeId === employeeId).sort(order);
}

/** Only the latest change of an employee, in a month that is not finalized, may be edited or deleted. */
export function canModifyChange(change: SalaryChange, history: SalaryChange[], finalizedMonths: string[]) {
  const latest = changesFor(history, change.employeeId).at(-1);
  return latest?.id === change.id && !finalizedMonths.includes(change.effectiveMonth);
}

/** "+3,000, +12%" style numbers for the live preview. */
export function changeDelta(from: number, to: number) {
  const delta = to - from;
  return { delta, percent: from > 0 ? Math.round((delta / from) * 1000) / 10 : null };
}

export interface SalaryCheck {
  /** The salary in force just before this change. */
  oldAmount: number;
  joiningMonth: string;
  finalizedMonths: string[];
  /** The month of the previous change, when there is one: a new change can't be earlier. */
  floorMonth?: string;
}

/** The same rules the server enforces; used by the form and the mock server. */
export function salaryChangeErrors(
  value: Partial<Omit<SalaryChangeInput, "amount">> & { amount: number },
  check: SalaryCheck,
): Partial<Record<"amount" | "changeType" | "effectiveMonth" | "reason", string>> {
  const errors: Partial<Record<"amount" | "changeType" | "effectiveMonth" | "reason", string>> = {};
  const { amount, changeType, effectiveMonth } = value;
  if (!Number.isInteger(amount) || amount < 0 || amount > 10_000_000) {
    errors.amount = t("salaryEdit.err.amount");
  } else if (amount === check.oldAmount) {
    errors.amount = t("salaryEdit.err.same");
  } else if (changeType === "increment" && amount < check.oldAmount) {
    errors.amount = t("salaryEdit.err.increment");
  } else if (changeType === "decrement" && amount > check.oldAmount) {
    errors.amount = t("salaryEdit.err.decrement");
  }
  if (changeType === "initial" && check.oldAmount !== 0) errors.changeType = t("salaryEdit.err.initial");
  if (changeType !== "initial" && !(value.reason ?? "").trim()) errors.reason = t("salaryEdit.err.reason");
  if (!effectiveMonth) {
    errors.effectiveMonth = t("employeeForm.required");
  } else if (effectiveMonth < check.joiningMonth) {
    errors.effectiveMonth = t("salaryEdit.err.joined");
  } else if (check.finalizedMonths.includes(effectiveMonth)) {
    errors.effectiveMonth = t("salaryEdit.err.finalized");
  } else if (check.floorMonth && effectiveMonth < check.floorMonth) {
    errors.effectiveMonth = t("salaryEdit.err.floor", { month: check.floorMonth });
  }
  return errors;
}
