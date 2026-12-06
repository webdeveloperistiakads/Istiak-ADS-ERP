"use client";
import { useState } from "react";
import { Avatar } from "@/components/surface/avatar";
import { Field } from "@/components/surface/field";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { monthLabel } from "@/lib/logic/admin-c";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import type { AdminView } from "./boundary";
import { useAdminCommand } from "./hooks";
import { currentMonth, groupDigits, salaryMissing } from "./salary-change-dialog";

/** Set the first salary of everyone who has none, with one effective month. */
export function BulkSalaryDialog({ view, open, onClose }: { view: AdminView; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {open && <BulkForm view={view} close={onClose} />}
    </Dialog>
  );
}

export const unsetEmployees = (view: AdminView) => view.employees.filter((item) => salaryMissing(view, item));

function BulkForm({ view, close }: { view: AdminView; close: () => void }) {
  const save = useAdminCommand();
  const toast = useToast();
  const list = unsetEmployees(view);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [month, setMonth] = useState(currentMonth());
  const [error, setError] = useState("");
  const months = [currentMonth(), ...Array.from({ length: 3 }, (_, index) => {
    const date = new Date(`${currentMonth()}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + index + 1);
    return date.toISOString().slice(0, 7);
  })];
  const filled = list.filter((item) => (amounts[item.id] ?? "") !== "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const items = filled.map((employee) => ({
      employeeId: employee.id,
      amount: Number((amounts[employee.id] ?? "").replace(/\D/g, "")),
    }));
    if (items.some((item) => !Number.isInteger(item.amount) || item.amount <= 0)) {
      setError(t("salaryEdit.err.positive"));
      return;
    }
    // One request, one transaction: all salaries are saved or none.
    save.mutate(
      { kind: "salaryBulk", effectiveMonth: month, items },
      {
        onSuccess: () => {
          toast({ title: t("salaryEdit.bulkSaved", { count: items.length }), tone: "success" });
          close();
        },
        onError: (failure) => setError(failure.message),
      },
    );
  }

  return (
    <DialogContent title={t("salaryEdit.bulkTitle")} description={t("salaryEdit.bulkHint")}>
      <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
        {list.length === 0 ? (
          <p className="text-body">{t("salaryEdit.bulkNone")}</p>
        ) : (
          <>
            <Field htmlFor="bulk-month" label={t("salaryEdit.effectiveFrom")}>
              <Select
                id="bulk-month"
                value={month}
                onChange={setMonth}
                options={months.map((item) => ({ value: item, label: monthLabel(item) }))}
              />
            </Field>
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {list.map((employee: Employee) => (
                <li key={employee.id} className="flex items-center gap-3">
                  <Avatar name={employee.fullName} tone={employee.avatarTone} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm text-white">{employee.fullName}</span>
                  <Input
                    className="w-36"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="25,000"
                    aria-label={t("salaryEdit.bulkAmount", { name: employee.fullName })}
                    value={amounts[employee.id] ?? ""}
                    onChange={(event) =>
                      setAmounts((current) => ({ ...current, [employee.id]: groupDigits(event.target.value) }))
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        )}
        {error && (
          <p role="alert" className="text-danger-text">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          {list.length > 0 && (
            <Button type="submit" disabled={save.isPending || filled.length === 0}>
              {t("salaryEdit.bulkSave")}
            </Button>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
