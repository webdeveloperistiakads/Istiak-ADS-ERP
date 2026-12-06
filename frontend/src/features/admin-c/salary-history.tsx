"use client";
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/components/surface/toast";
import { formatNumber, formatSigned } from "@/lib/format";
import { canModifyChange, changesFor } from "@/lib/logic/salary";
import { monthLabel } from "@/lib/logic/admin-c";
import { t } from "@/lib/i18n";
import type { SalaryChange, SalaryIncrement } from "@/lib/api/admin-c-types";
import { useAdminCommand } from "./hooks";

/** Salary history timeline, latest on top. `onEdit`/`finalizedMonths` are admin-only: leave them off for read-only. */
export function SalaryTimeline({
  history,
  employeeId,
  legacy = [],
  startingBase,
  finalizedMonths,
  onEdit,
}: {
  history: SalaryChange[];
  employeeId: string;
  legacy?: SalaryIncrement[];
  startingBase?: number;
  finalizedMonths?: string[];
  onEdit?: (entry: SalaryChange) => void;
}) {
  const [removing, setRemoving] = useState<SalaryChange | null>(null);
  const remove = useAdminCommand();
  const toast = useToast();
  const rows = changesFor(history, employeeId).reverse();
  const empty = rows.length === 0 && legacy.length === 0;
  return (
    <>
      {empty && <p className="type-label text-xs">{t("salaryEdit.noHistory")}</p>}
      <ol className="space-y-4 border-l border-sky/40 pl-4">
        {rows.map((item) => {
          const up = item.newAmount >= item.oldAmount;
          const editable = Boolean(onEdit && finalizedMonths && canModifyChange(item, history, finalizedMonths));
          return (
            <li key={item.id} data-testid="salary-change">
              <p className="flex items-start justify-between gap-3 text-xs font-semibold text-white">
                <span>
                  {t(`salaryEdit.typeShort.${item.changeType}`)} · {monthLabel(item.effectiveMonth)}
                </span>
                <span className={up ? "text-success-text" : "text-danger-text"}>
                  {formatSigned(item.newAmount - item.oldAmount)}
                </span>
              </p>
              <p className="tabular mt-1 text-xs text-body">
                {formatNumber(item.oldAmount)} → {formatNumber(item.newAmount)}
              </p>
              {item.reason && <p className="mt-1 text-xs text-body">{item.reason}</p>}
              <p className="type-label mt-1 flex items-center gap-2 text-xs">
                <span>
                  {item.createdAt.slice(0, 10)}
                  {item.changedBy ? ` · ${t("salaryEdit.by", { name: item.changedBy })}` : ""}
                </span>
                {editable && (
                  <span className="ml-auto flex gap-1">
                    <button
                      type="button"
                      className="rounded p-1 text-muted hover:text-white"
                      aria-label={`${t("salaryEdit.edit")}: ${monthLabel(item.effectiveMonth)}`}
                      onClick={() => onEdit?.(item)}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      className="rounded p-1 text-muted hover:text-danger-text"
                      aria-label={`${t("salaryEdit.remove")}: ${monthLabel(item.effectiveMonth)}`}
                      onClick={() => setRemoving(item)}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </span>
                )}
              </p>
            </li>
          );
        })}
        {[...legacy]
          .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
          .map((item) => (
            <li key={item.id}>
              <p className="flex justify-between gap-3 text-xs font-semibold text-white">
                <span>{item.reason}</span>
                <span className="text-success-text">{formatSigned(item.amount)}</span>
              </p>
              <p className="type-label mt-1 text-xs">
                {item.effectiveDate} · {t("salaryEdit.legacyIncrement")}
              </p>
            </li>
          ))}
        {startingBase !== undefined && (
          <li>
            <p className="text-xs font-semibold text-white">
              {t("adminC.joined")} · {formatNumber(startingBase)}
            </p>
            <p className="type-label mt-1 text-xs">{t("adminC.startingBase")}</p>
          </li>
        )}
      </ol>
      <Dialog open={Boolean(removing)} onOpenChange={(open) => !open && setRemoving(null)}>
        {removing && (
          <DialogContent
            title={t("salaryEdit.removeTitle")}
            description={t("salaryEdit.removeBody", {
              amount: formatNumber(removing.oldAmount),
              month: monthLabel(removing.effectiveMonth),
            })}
          >
            {remove.error && (
              <p role="alert" className="text-danger-text">
                {remove.error.message}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setRemoving(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { kind: "salaryChangeDelete", id: removing.id },
                    {
                      onSuccess: () => {
                        toast({ title: t("salaryEdit.removed"), tone: "success" });
                        setRemoving(null);
                      },
                    },
                  )
                }
              >
                {t("salaryEdit.remove")}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
