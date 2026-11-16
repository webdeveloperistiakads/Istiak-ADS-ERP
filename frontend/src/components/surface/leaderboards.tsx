"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar } from "./avatar";
import { Badge, PointsBadge } from "./badge";
import { GlassCard } from "./glass-card";
import { DataTable } from "./data-table";
import { ProgressBar } from "./progress-bar";
import type { RankedEmployee } from "@/lib/api/work-types";
import type { Department } from "@/types";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function LeaderboardPodium({
  rows,
  departments,
  productivity = false,
}: {
  rows: RankedEmployee[];
  departments: Department[];
  productivity?: boolean;
}) {
  return (
    <div className="mx-auto mt-6 flex max-w-3xl items-end justify-center gap-3 sm:gap-6">
      {[1, 0, 2].map((i) => {
        const row = rows[i];
        if (!row) return null;
        return (
          <div key={row.employee.id} className="flex min-w-0 flex-1 flex-col items-center text-center">
            <Avatar
              name={row.employee.fullName}
              tone={row.employee.avatarTone}
              size={i === 0 ? "xl" : "lg"}
            />
            <p className="mt-3 text-xs font-semibold text-white sm:text-sm">{row.employee.fullName}</p>
            <p className="type-label mt-1 text-[10px] sm:text-xs">
              {departments.find((d) => d.id === row.employee.departmentId)?.name}
            </p>
            {productivity && <p className="type-label mt-3 hidden text-xs sm:block">{row.insight}</p>}
            <GlassCard
              padding="sm"
              className={cn("mt-3 w-full rounded-b-none", i === 0 ? "min-h-44" : "min-h-32")}
            >
              <Badge
                tone={row.rank === 1 ? "warning" : "neutral"}
                dot={false}
                className={cn(
                  "size-9 justify-center rounded-full border-2 shadow-lg",
                  row.rank === 1
                    ? "border-warning/70 bg-warning/15 text-warning-text"
                    : row.rank === 2
                      ? "border-white/50 bg-white/10 text-white"
                      : "border-warning/50 bg-gradient-to-br from-warning/20 to-danger/15 text-warning-text",
                )}
              >
                {row.rank}
              </Badge>
              <p className="tabular mt-3 text-3xl font-bold text-white">{row.value}</p>
              <p className="type-label mt-1">{t(productivity ? "work.scoreUnit" : "work.pointsUnit")}</p>
            </GlassCard>
          </div>
        );
      })}
    </div>
  );
}

export function LeaderboardTable({
  rows,
  departments,
  productivity = false,
  highlightId,
  maximum,
}: {
  rows: RankedEmployee[];
  departments: Department[];
  productivity?: boolean;
  /** Employee panel: highlights this person's row and marks it "You". */
  highlightId?: string;
  maximum?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const max = maximum ?? Math.max(1, ...rows.map((row) => Math.abs(row.value)));
  return (
    <>
      <DataTable
        caption={t("nav.leaderboards")}
        rows={rows}
        rowKey={(r) => r.employee.id}
        selectedRowKey={highlightId}
        pageSize={showAll ? undefined : 10}
        summary={({ from, to, total }) =>
          t("table.showing", {
            from: from + (rows[0]?.rank ?? 1) - 1,
            to: to + (rows[0]?.rank ?? 1) - 1,
            total: total + (rows[0]?.rank ?? 1) - 1,
          })
        }
        columns={[
          {
            key: "rank",
            header: t("work.rank"),
            sortValue: (r) => r.rank,
            cell: (r) => r.rank,
          },
          {
            key: "employee",
            header: t("people.employee"),
            sortValue: (r) => r.employee.fullName,
            cell: (r) => (
              <div className="flex items-center gap-3 py-3">
                <Avatar name={r.employee.fullName} tone={r.employee.avatarTone} />
                <div>
                  <p className="font-semibold text-white">{r.employee.fullName}</p>
                  <p className="type-label text-xs">
                    {departments.find((d) => d.id === r.employee.departmentId)?.name}
                    {r.employee.id === highlightId && (
                      <span className="text-sky-text">{" · " + t("me.leaderboards.you")}</span>
                    )}
                  </p>
                </div>
              </div>
            ),
          },
          {
            key: "value",
            header: t(productivity ? "work.score" : "work.count"),
            sortValue: (r) => r.value,
            cell: (r) =>
              productivity ? (
                <div className="flex w-28 items-center gap-3">
                  <ProgressBar value={r.value} label={t("work.score")} />
                  <strong>{r.value}</strong>
                </div>
              ) : (
                <PointsBadge points={r.value} />
              ),
          },
          ...(!productivity
            ? [
                {
                  key: "bar",
                  header: t("qa.pointsBar"),
                  cell: (r: RankedEmployee) => (
                    <div className="w-32">
                      <ProgressBar
                        value={(Math.abs(r.value) / max) * 100}
                        tone={r.value < 0 ? "danger" : "sky"}
                        label={t("qa.pointsBar")}
                      />
                    </div>
                  ),
                },
              ]
            : []),
          {
            key: "change",
            header: t("work.change"),
            cell: (r) =>
              r.previousRank ? (
                <span
                  className={
                    r.previousRank > r.rank
                      ? "text-success-text"
                      : r.previousRank < r.rank
                        ? "text-danger-text"
                        : "text-muted"
                  }
                >
                  {r.previousRank > r.rank ? "▲ " : r.previousRank < r.rank ? "▼ " : ""}
                  {Math.abs(r.previousRank - r.rank) || "—"}
                </span>
              ) : (
                "—"
              ),
          },
          ...(productivity
            ? [
                {
                  key: "insight",
                  header: t("work.insight"),
                  cell: (r: RankedEmployee) => (
                    <p className="max-w-lg whitespace-normal py-3 text-xs">
                      {r.insight ?? t("work.notAvailable")}
                    </p>
                  ),
                },
              ]
            : []),
        ]}
      />
      {rows.length > 10 && (
        <div className="border-t border-line-soft p-4 text-right">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
            {t(showAll ? "qa.showLess" : "qa.showAll")}
          </Button>
        </div>
      )}
    </>
  );
}
