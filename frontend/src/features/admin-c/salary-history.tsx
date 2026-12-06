"use client";
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/components/surface/toast";
import { formatNumber, formatSigned } from "@/lib/format";
import { changesFor } from "@/lib/logic/salary";
import { monthLabel } from "@/lib/logic/admin-c";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import type { SalaryChange, SalaryChangeType, SalaryIncrement } from "@/lib/api/admin-c-types";
import { useAdminCommand } from "./hooks";

const badge: Record<SalaryChangeType, string> = {
  initial: "bg-sky/15 text-sky-text",
  increment: "bg-success/15 text-success-text",
  decrement: "bg-danger/15 text-danger-text",
  correction: "bg-warning/15 text-warning-text",
};

const when = (iso?: string) => (iso ? iso.slice(0, 10) : "");

/**
 * Salary history timeline, latest on top. Leave `onEdit` off for the read-only employee view.
 * Legacy increments (an employee with no history yet) are listed read-only.
 */
export function SalaryTimeline({
  history,
  employeeId,
  legacy = [],
  startingBase,
  finalizedMonths = [],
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
  const chain = changesFor(history, employeeId);
  const rows = [...chain].reverse();
  const onlyOne = chain.length === 1;
  const empty = rows.length === 0 && legacy.length === 0;
  return (
    <>
      {empty && <p className="type-label text-xs">{t("salaryEdit.noHistory")}</p>}
      <ol className="space-y-4 border-l border-sky/40 pl-4">
        {rows.map((item) => {
          const diff = item.newAmount - item.oldAmount;
          const locked = finalizedMonths.includes(item.effectiveMonth);
          const noDelete = item.changeType === "initial" && !onlyOne;
          return (
            <li key={item.id} data-testid="salary-change">
              <p className="flex items-start justify-between gap-3 text-xs font-semibold text-white">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px]", badge[item.changeType])}>
                    {t(`salaryEdit.typeShort.${item.changeType}`)}
                  </span>
                  {monthLabel(item.effectiveMonth)}
                  {item.editedAt && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-normal text-muted">
                      {t("salaryEdit.editedTag")}
                    </span>
                  )}
                </span>
                {diff !== 0 && (
                  <span className={diff > 0 ? "text-success-text" : "text-danger-text"}>{formatSigned(diff)}</span>
                )}
              </p>
              <p className="tabular mt-1 text-xs text-body">
                {formatNumber(item.oldAmount)} → {formatNumber(item.newAmount)}
              </p>
              {item.reason && <p className="mt-1 text-xs text-body">{item.reason}</p>}
              <p className="type-label mt-1 flex items-center gap-2 text-xs">
                <span>
                  {when(item.createdAt)}
                  {item.changedBy ? ` · ${t("salaryEdit.by", { name: item.changedBy })}` : ""}
                  {item.editedAt
                    ? ` · ${t("salaryEdit.edited", { name: item.editedBy ?? "—", date: when(item.editedAt) })}`
                    : ""}
                </span>
                {onEdit && (
                  <span className="ml-auto flex shrink-0 gap-1">
                    <button
                      type="button"
                      disabled={locked}
                      title={locked ? t("salaryEdit.blockedFinal") : t("salaryEdit.edit")}
                      className="rounded p-1 text-muted hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label={`${t("salaryEdit.edit")}: ${monthLabel(item.effectiveMonth)}`}
                      onClick={() => onEdit(item)}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={locked || noDelete}
                      title={locked ? t("salaryEdit.blockedFinal") : noDelete ? t("salaryEdit.blockedInitial") : t("salaryEdit.remove")}
                      className="rounded p-1 text-muted hover:text-danger-text disabled:cursor-not-allowed disabled:opacity-40"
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
        {!chain.length &&
          [...legacy]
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
        {!chain.length && startingBase !== undefined && (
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
            description={`${t(`salaryEdit.typeShort.${removing.changeType}`)} · ${monthLabel(removing.effectiveMonth)} · ${formatNumber(removing.oldAmount)} → ${formatNumber(removing.newAmount)}. ${t("salaryEdit.removeBody")}`}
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
