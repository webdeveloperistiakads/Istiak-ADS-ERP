"use client";
import { useState } from "react";
import { Avatar } from "@/components/surface/avatar";
import { Field } from "@/components/surface/field";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import { MOCK_MONTH, todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { baseForMonth, monthLabel } from "@/lib/logic/admin-c";
import { changeDelta, changesFor, salaryChangeErrors } from "@/lib/logic/salary";
import type { SalaryChange, SalaryChangeType } from "@/lib/api/admin-c-types";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import type { AdminView } from "./boundary";
import { useAdminCommand } from "./hooks";

const TYPES: SalaryChangeType[] = ["initial", "edit", "increment", "decrement"];

export const currentMonth = () => (isMockMode ? MOCK_MONTH : todayDate().slice(0, 7));

function shift(month: string, by: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
}

/** Today's salary before any change: what the table shows as "Base". */
export function currentSalary(view: AdminView, employee: Employee) {
  return baseForMonth(employee, currentMonth(), view.admin.increments, view.admin.salaryHistory ?? []);
}

/** "25000" -> "25,000"; keeps digits only. */
function groupDigits(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  return digits ? formatNumber(Number(digits)) : "";
}

export interface SalaryDialogTarget {
  employee: Employee;
  /** Preselect a type (the "Add increment" button). */
  type?: SalaryChangeType;
  /** Correct this entry instead of adding a new one. */
  entry?: SalaryChange;
}

export function SalaryChangeDialog({
  view,
  target,
  onClose,
}: {
  view: AdminView;
  target: SalaryDialogTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      {target && <SalaryChangeForm key={target.entry?.id ?? target.type ?? "set"} view={view} target={target} close={onClose} />}
    </Dialog>
  );
}

function SalaryChangeForm({
  view,
  target,
  close,
}: {
  view: AdminView;
  target: SalaryDialogTarget;
  close: () => void;
}) {
  const { employee, entry } = target;
  const history = view.admin.salaryHistory ?? [];
  const save = useAdminCommand();
  const toast = useToast();
  const base = currentSalary(view, employee);
  const others = changesFor(history, employee.id).filter((item) => item.id !== entry?.id);
  const floorMonth = others.at(-1)?.effectiveMonth;
  const month0 = currentMonth();
  // The salary this change replaces: a corrected entry keeps its own "old" value.
  const oldAmount =
    entry?.oldAmount ?? baseForMonth(employee, floorMonth && floorMonth > month0 ? floorMonth : month0, view.admin.increments, history);
  const [amount, setAmount] = useState(entry ? groupDigits(String(entry.newAmount)) : "");
  const [type, setType] = useState<SalaryChangeType>(
    entry?.changeType ?? target.type ?? (oldAmount === 0 ? "initial" : "edit"),
  );
  const [month, setMonth] = useState(entry?.effectiveMonth ?? (floorMonth && floorMonth > month0 ? floorMonth : month0));
  const [reason, setReason] = useState(entry?.reason ?? "");
  const [submitted, setSubmitted] = useState(false);
  const value = Number(amount.replace(/\D/g, ""));
  const hasAmount = amount !== "";
  const errors = salaryChangeErrors(
    { amount: hasAmount ? value : Number.NaN, changeType: type, effectiveMonth: month, reason },
    {
      oldAmount,
      joiningMonth: (employee.joiningDate ?? "0000-00").slice(0, 7),
      finalizedMonths: view.admin.finalized.map((item) => item.month),
      floorMonth,
    },
  );
  const shown = submitted ? errors : {};
  const department = view.departments.find((item) => item.id === employee.departmentId)?.name;
  const delta = hasAmount ? changeDelta(oldAmount, value) : null;
  const months = Array.from({ length: 20 }, (_, index) => shift(month0, index - 6)).filter(
    (item) => item >= (employee.joiningDate ?? "0000-00").slice(0, 7) && (!floorMonth || item >= floorMonth),
  );
  if (!months.includes(month)) months.unshift(month);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    const input = { amount: value, changeType: type, effectiveMonth: month, reason: reason.trim() };
    save.mutate(
      entry ? { kind: "salaryChangeEdit", id: entry.id, ...input } : { kind: "salaryChange", employeeId: employee.id, ...input },
      {
        onSuccess: () => {
          toast({ title: t("salaryEdit.saved"), tone: "success" });
          close();
        },
      },
    );
  }

  return (
    <DialogContent title={t("salaryEdit.title")} description={employee.fullName}>
      <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex items-center gap-3">
          <Avatar name={employee.fullName} tone={employee.avatarTone} />
          <div className="min-w-0">
            <p className="font-semibold text-white">{employee.fullName}</p>
            <p className="type-label text-xs">{[department, employee.id].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="ml-auto text-right">
            <p className="type-label text-xs">{t("salaryEdit.currentBase")}</p>
            <p className="tabular font-semibold text-white">
              {base > 0 ? `${formatNumber(base)} BDT` : t("salaryEdit.notSet")}
            </p>
          </div>
        </div>
        <Field htmlFor="salary-amount" label={t("salaryEdit.newBase")} required error={shown.amount}>
          <Input
            id="salary-amount"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            placeholder="25,000"
            value={amount}
            aria-invalid={Boolean(shown.amount)}
            onChange={(event) => setAmount(groupDigits(event.target.value))}
          />
        </Field>
        {delta && !Number.isNaN(value) && (
          <p role="status" aria-live="polite" className="well tabular px-3 py-2 text-sm text-body">
            {oldAmount === 0
              ? t("salaryEdit.previewNew", { to: formatNumber(value) })
              : t("salaryEdit.preview", {
                  from: formatNumber(oldAmount),
                  to: formatNumber(value),
                  delta: `${delta.delta >= 0 ? "+" : "−"}${formatNumber(Math.abs(delta.delta))}`,
                  percent: delta.percent === null ? "" : `, ${delta.delta >= 0 ? "+" : "−"}${Math.abs(delta.percent)}%`,
                })}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field htmlFor="salary-type" label={t("salaryEdit.changeType")} required error={shown.changeType}>
            <Select
              id="salary-type"
              value={type}
              onChange={(next) => setType(next as SalaryChangeType)}
              options={TYPES.map((item) => ({ value: item, label: t(`salaryEdit.type.${item}`) }))}
            />
          </Field>
          <Field htmlFor="salary-month" label={t("salaryEdit.effectiveFrom")} required error={shown.effectiveMonth}>
            <Select
              id="salary-month"
              value={month}
              onChange={setMonth}
              options={months.map((item) => ({ value: item, label: monthLabel(item) }))}
            />
          </Field>
        </div>
        <Field
          htmlFor="salary-reason"
          label={t("salaryEdit.reason")}
          required={type !== "initial"}
          hint={type === "initial" ? t("salaryEdit.reasonOptional") : undefined}
          error={shown.reason}
        >
          <Input
            id="salary-reason"
            maxLength={200}
            value={reason}
            aria-invalid={Boolean(shown.reason)}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {save.error && (
          <p role="alert" className="text-danger-text">
            {save.error.message}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {t("salaryEdit.save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
