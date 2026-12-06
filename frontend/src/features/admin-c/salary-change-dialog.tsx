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
import {
  changeDelta,
  changesFor,
  chainErrors,
  convertLegacy,
  draftEntry,
  hasHistory,
  salaryAtMonth,
} from "@/lib/logic/salary";
import type { AdminCommand, SalaryChange, SalaryChangeInput, SalaryChangeType } from "@/lib/api/admin-c-types";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import type { AdminView } from "./boundary";
import { useAdminCommand } from "./hooks";

export const currentMonth = () => (isMockMode ? MOCK_MONTH : todayDate().slice(0, 7));
const today = () => (isMockMode ? `${MOCK_MONTH}-10` : todayDate());

function shift(month: string, by: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
}

/** An employee's chain: the history, or the legacy base + increments read as one. */
export function chainFor(view: AdminView, employee: Employee): SalaryChange[] {
  const history = view.admin.salaryHistory ?? [];
  return hasHistory(history, employee.id)
    ? changesFor(history, employee.id)
    : changesFor(convertLegacy(employee, view.admin.increments, "", today()), employee.id);
}

/** Today's base salary. */
export function currentSalary(view: AdminView, employee: Employee) {
  return baseForMonth(employee, currentMonth(), view.admin.increments, view.admin.salaryHistory ?? []);
}

/** True while the employee has no starting salary at all: the "Set salary first" state. */
export function salaryMissing(view: AdminView, employee: Employee) {
  return chainFor(view, employee).length === 0;
}

/** "25000" -> "25,000"; keeps digits only. */
export function groupDigits(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  return digits ? formatNumber(Number(digits)) : "";
}

export type SalaryMode = "set" | "edit" | "increment" | "entry";
export interface SalaryDialogTarget {
  employee: Employee;
  mode: SalaryMode;
  /** For mode "entry": the entry to edit. */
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
      {target && <SalaryChangeForm key={`${target.mode}-${target.entry?.id ?? ""}`} view={view} target={target} close={onClose} />}
    </Dialog>
  );
}

type Choice = "correct" | "change";
type Kind = "increment" | "decrement" | "correction";

function SalaryChangeForm({ view, target, close }: { view: AdminView; target: SalaryDialogTarget; close: () => void }) {
  const { employee, mode, entry } = target;
  const save = useAdminCommand();
  const toast = useToast();
  const chain = chainFor(view, employee);
  const latest = chain.at(-1);
  const now = currentMonth();
  const base = currentSalary(view, employee);
  const joining = (employee.joiningDate ?? "0000-00").slice(0, 7);
  const finalized = view.admin.finalized.map((item) => item.month);
  const department = view.departments.find((item) => item.id === employee.departmentId)?.name;

  const [choice, setChoice] = useState<Choice>("correct");
  const [kind, setKind] = useState<Kind>(
    entry && entry.changeType !== "initial" ? entry.changeType : mode === "edit" ? "increment" : "increment",
  );
  const [useTotal, setUseTotal] = useState(false);
  const [amount, setAmount] = useState(entry ? groupDigits(String(entry.amount)) : "");
  const [month, setMonth] = useState(entry?.effectiveMonth ?? (mode === "set" ? (joining > now ? joining : now) : now));
  const [reason, setReason] = useState(entry?.reason ?? "");
  const [submitted, setSubmitted] = useState(false);

  const value = amount === "" ? Number.NaN : Number(amount.replace(/\D/g, ""));
  // An employee still on the old base + increments has no entry to edit yet: a correction adds one.
  const onHistory = hasHistory(view.admin.salaryHistory ?? [], employee.id);
  const editingLatest = mode === "edit" && choice === "correct" && onHistory ? latest : undefined;
  const editingEntry = mode === "entry" ? entry : editingLatest ? latest : undefined;
  const type: SalaryChangeType = mode === "set" ? "initial" : mode === "entry" ? (entry!.changeType === "initial" ? "initial" : kind) : kind;

  // What the typed number means: a delta, an absolute salary, or (toggle / correct) a new total.
  let input: SalaryChangeInput | null = null;
  let from = base;
  let to = Number.NaN;
  if (!Number.isNaN(value)) {
    const total = mode === "edit" && choice === "correct" ? value : mode === "increment" && useTotal ? value : null;
    if (total !== null) {
      const before = latest && editingLatest ? latest.oldAmount : salaryAtMonth(chain, month);
      const delta = total - before;
      const asEntry = editingLatest && latest ? latest.changeType : "relative";
      const kindOf: SalaryChangeType =
        asEntry === "initial" ? "initial" : asEntry === "correction" || !chain.length ? "correction" : delta >= 0 ? "increment" : "decrement";
      input = {
        amount: kindOf === "initial" || kindOf === "correction" ? total : Math.abs(delta),
        changeType: kindOf,
        effectiveMonth: editingLatest && latest ? latest.effectiveMonth : month,
        reason,
      };
      from = mode === "increment" ? salaryAtMonth(chain, month) : base;
      to = total;
    } else {
      input = { amount: value, changeType: type, effectiveMonth: month, reason };
      const draft = changesFor(
        [...chain.filter((item) => item.id !== entry?.id), draftEntry(employee.id, input, entry?.id ?? "draft")],
        employee.id,
      ).find((item) => item.id === (entry?.id ?? "draft"));
      from = draft?.oldAmount ?? 0;
      to = draft?.newAmount ?? Number.NaN;
    }
  }

  const others = chain.filter((item) => item.id !== editingEntry?.id);
  const errors = input
    ? chainErrors(changesFor([...others, draftEntry(employee.id, input, editingEntry?.id ?? "draft", editingEntry?.createdAt ?? "9999")], employee.id), joining)
    : { amount: t("salaryEdit.err.amount") };
  if (input && finalized.includes(input.effectiveMonth)) errors.effectiveMonth = t("salaryEdit.err.finalized");
  if (mode === "edit" && choice === "correct" && input && !reason.trim()) errors.reason = t("salaryEdit.err.reason");
  const shown = submitted ? errors : {};

  const monthOptions = Array.from({ length: 20 }, (_, i) => shift(now, i - 6))
    .filter((item) => item >= joining && !finalized.includes(item))
    .concat(finalized.includes(month) || month < joining ? [] : [month]);
  const months = [...new Set(monthOptions)].sort();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!input || Object.keys(errors).length) return;
    const clean = { ...input, reason: reason.trim() };
    const command: AdminCommand = editingEntry
      ? { kind: "salaryChangeEdit", id: editingEntry.id, ...clean }
      : { kind: "salaryChange", employeeId: employee.id, ...clean };
    save.mutate(command, {
      onSuccess: () => {
        toast({ title: t("salaryEdit.saved"), tone: "success" });
        close();
      },
    });
  }

  const title =
    mode === "set" ? t("salaryEdit.setTitle") : mode === "increment" ? t("salaryEdit.incTitle") : mode === "entry" ? t("salaryEdit.entryTitle") : t("salaryEdit.editTitle");
  const amountLabel =
    mode === "set"
      ? t("salaryEdit.newBase")
      : mode === "edit" && choice === "correct"
        ? t("salaryEdit.newBase")
        : mode === "increment" && useTotal
          ? t("salaryEdit.newTotal")
          : mode === "increment"
            ? t("salaryEdit.incAmount")
            : t(`salaryEdit.amountFor.${type}`);
  const showKind = (mode === "edit" && choice === "change") || (mode === "entry" && entry?.changeType !== "initial");
  const showMonth = !(mode === "edit" && choice === "correct");
  const reasonRequired = type !== "initial" || (mode === "edit" && choice === "correct");
  const delta = !Number.isNaN(to) ? changeDelta(from, to) : null;

  return (
    <DialogContent title={title} description={employee.fullName}>
      <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex items-center gap-3">
          <Avatar name={employee.fullName} tone={employee.avatarTone} />
          <div className="min-w-0">
            <p className="font-semibold text-white">{employee.fullName}</p>
            <p className="type-label text-xs">{[department, employee.id].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="ml-auto text-right">
            <p className="type-label text-xs">{t("salaryEdit.currentBase")}</p>
            <p className="tabular font-semibold text-white">{base > 0 ? `${formatNumber(base)} BDT` : t("salaryEdit.notSet")}</p>
          </div>
        </div>

        {mode === "edit" && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-medium text-white">{t("salaryEdit.editChoice")}</legend>
            {(["correct", "change"] as const).map((item) => (
              <label key={item} className="well flex cursor-pointer items-start gap-3 p-3 has-[:checked]:border-sky">
                <input
                  type="radio"
                  name="salary-choice"
                  className="mt-1"
                  checked={choice === item}
                  onChange={() => setChoice(item)}
                />
                <span>
                  <span className="block text-sm font-semibold text-white">
                    {t(item === "correct" ? "salaryEdit.optCorrect" : "salaryEdit.optChange")}
                  </span>
                  <span className="type-label block text-xs">
                    {t(item === "correct" ? "salaryEdit.optCorrectHint" : "salaryEdit.optChangeHint")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {showKind && (
          <Field htmlFor="salary-kind" label={t("salaryEdit.changeKind")} required>
            <Select
              id="salary-kind"
              value={kind}
              onChange={(next) => setKind(next as Kind)}
              options={(["increment", "decrement", "correction"] as const).map((item) => ({ value: item, label: t(`salaryEdit.kind.${item}`) }))}
            />
          </Field>
        )}

        <Field htmlFor="salary-amount" label={amountLabel} required error={shown.amount}>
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
        {mode === "increment" && (
          <label className="flex items-center gap-2 text-sm text-body">
            <input type="checkbox" checked={useTotal} onChange={(event) => setUseTotal(event.target.checked)} />
            {t("salaryEdit.useTotal")}
          </label>
        )}

        {delta && (
          <p role="status" aria-live="polite" className="well tabular px-3 py-2 text-sm text-body">
            {from === 0
              ? t("salaryEdit.previewNew", { to: formatNumber(to) })
              : t("salaryEdit.preview", {
                  from: formatNumber(from),
                  to: formatNumber(to),
                  delta: `${delta.delta >= 0 ? "+" : "−"}${formatNumber(Math.abs(delta.delta))}`,
                  percent: delta.percent === null ? "" : `, ${delta.delta >= 0 ? "+" : "−"}${Math.abs(delta.percent)}%`,
                })}
          </p>
        )}

        {showMonth && (
          <Field htmlFor="salary-month" label={t("salaryEdit.effectiveFrom")} required error={shown.effectiveMonth}>
            <Select
              id="salary-month"
              value={month}
              onChange={setMonth}
              options={months.map((item) => ({ value: item, label: monthLabel(item) }))}
            />
          </Field>
        )}
        <Field
          htmlFor="salary-reason"
          label={mode === "set" ? t("salaryEdit.setNote") : t("salaryEdit.reason")}
          required={reasonRequired}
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
        {shown.changeType && (
          <p role="alert" className="text-danger-text">
            {shown.changeType}
          </p>
        )}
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
