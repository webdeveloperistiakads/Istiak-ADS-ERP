"use client";

import { formatShortDate } from "@/lib/format";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { ProductivityPeriod, ProductivityScore } from "@/lib/api/phase8-types";
import type { Department } from "@/types";
import { useSession } from "@/lib/auth/session";
import { formatDuration } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { GlassCard, CardHeader } from "./glass-card";
import { LeaderboardPodium } from "./leaderboards";
import { DataTable } from "./data-table";
import { QueryState } from "./query-state";
import { Badge } from "./badge";
import { ProgressBar } from "./progress-bar";

export function ProductivityBoard({
  period,
  departments,
  admin = false,
}: {
  period: ProductivityPeriod;
  departments: Department[];
  admin?: boolean;
}) {
  const session = useSession();
  const [selected, setSelected] = useState<string | null>(null);
  const [formula, setFormula] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const query = useQuery({
    queryKey: ["productivity", "leaderboard", session.data?.username, period],
    queryFn: () => api.productivity.leaderboard({ period }),
  });
  const detail = useQuery({
    queryKey: ["productivity", "details", session.data?.username, period, selected],
    queryFn: () =>
      admin ? api.productivity.details(selected!, { period }) : api.productivity.mine({ period }),
    enabled: Boolean(selected),
  });
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <QueryState />;
  const ranked = query.data.filter((row) => row.rank !== null && row.score !== null);
  return (
    <>
      <GlassCard surface="tint">
        <CardHeader
          title={t("phase8.productivity.title")}
          subtitle={t("phase8.productivity.disclaimer")}
          action={<Badge>{t("phase8.productivity.mock")}</Badge>}
        />
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setFormula(true)}>
            {t("phase8.productivity.how")}
          </Button>
          {!admin && (
            <Button variant="secondary" onClick={() => setSelected(session.data?.employeeId ?? "mine")}>
              {t("phase8.productivity.mine")}
            </Button>
          )}
        </div>
        <LeaderboardPodium
          departments={departments}
          productivity
          rows={ranked.slice(0, 3).map((r) => ({
            employee: r.employee,
            rank: r.rank!,
            value: r.score!,
            previousRank: r.previousRank,
            insight: t("phase8.productivity.coverage", { percent: Math.round(r.coverage * 100) }),
          }))}
        />
      </GlassCard>
      <GlassCard padding="none" className="min-w-0 overflow-hidden">
        <DataTable
          caption={t("phase8.productivity.title")}
          rows={query.data}
          pageSize={showAll ? undefined : 10}
          rowKey={(r) => r.employee.id}
          columns={[
            { key: "rank", header: t("work.rank"), cell: (r) => r.rank ?? "—" },
            { key: "name", header: t("people.employee"), cell: (r) => r.employee.fullName },
            {
              key: "department",
              header: t("people.department"),
              cell: (r) => departments.find((d) => d.id === r.employee.departmentId)?.name,
            },
            {
              key: "score",
              header: t("work.score"),
              cell: (r) =>
                r.score === null ? (
                  t("phase8.productivity.noData")
                ) : (
                  <div className="flex w-36 items-center gap-3">
                    <ProgressBar value={r.score} label={t("work.score")} />
                    <strong className="shrink-0">{r.score} / 100</strong>
                  </div>
                ),
            },
            {
              key: "coverage",
              header: t("phase8.productivity.coverageLabel"),
              cell: (r) => `${Math.round(r.coverage * 100)}%`,
            },
            {
              key: "change",
              header: t("work.change"),
              cell: (r) => (r.rank && r.previousRank ? r.previousRank - r.rank : "—"),
            },
            ...(admin
              ? [
                  {
                    key: "details",
                    header: t("people.actions"),
                    cell: (r: (typeof query.data)[number]) => (
                      <Button size="sm" variant="secondary" onClick={() => setSelected(r.employee.id)}>
                        {t("phase8.reports.view")}
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {query.data.length > 10 && (
          <div className="border-t border-line-soft p-4 text-right">
            <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
              {t(showAll ? "qa.showLess" : "qa.showAll")}
            </Button>
          </div>
        )}
      </GlassCard>
      <Dialog open={formula} onOpenChange={setFormula}>
        <DialogContent title={t("phase8.productivity.how")}>
          <Formula />
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-[850px]" title={t("phase8.productivity.inputs")}>
          {detail.error ? (
            <QueryState error={detail.error} retry={() => void detail.refetch()} />
          ) : detail.data ? (
            <ScoreDetails score={detail.data} />
          ) : (
            <QueryState />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Formula() {
  return (
    <div className="space-y-4 text-sm text-body">
      <p>{t("phase8.productivity.formula")}</p>
      <pre className="whitespace-pre-wrap break-words text-xs leading-6">
        {(
          [
            "qualityEquation",
            "workEquation",
            "breakEquation",
            "overtimeEquation",
            "meetingEquation",
            "scoreEquation",
          ] as const
        )
          .map((key) => t(`phase8.productivity.${key}`))
          .join("\n")}
      </pre>
      {(
        ["timeDefinitions", "reportDefinitions", "bounds", "excluded", "provisional", "heuristic"] as const
      ).map((key) => (
        <p key={key}>{t(`phase8.productivity.${key}`)}</p>
      ))}
    </div>
  );
}

function ScoreDetails({ score }: { score: ProductivityScore }) {
  return (
    <div className="space-y-5">
      <p className="type-body">
        {formatShortDate(score.from)} – {formatShortDate(score.to)} ·{" "}
        {score.score ?? t("phase8.productivity.noData")} / 100
      </p>
      <p className="type-label">
        {t("phase8.productivity.coverage", { percent: Math.round(score.coverage * 100) })}
      </p>
      <Formula />
      <DataTable
        caption={t("phase8.productivity.inputs")}
        rows={score.inputs}
        rowKey={(r) => r.date}
        columns={[
          { key: "date", header: t("phase8.reports.date"), cell: (r) => formatShortDate(r.date) },
          ...(
            [
              "scheduledSeconds",
              "workingSeconds",
              "breakSeconds",
              "meetingSeconds",
              "approvedOvertimeSeconds",
            ] as const
          ).map((key) => ({
            key,
            header: t(`phase8.productivity.${key}`),
            cell: (r: ProductivityScore["inputs"][number]) => formatDuration(Math.floor(r[key] / 60)),
          })),
          { key: "done", header: t("phase8.reports.done"), cell: (r) => r.doneCount },
          { key: "upcoming", header: t("phase8.reports.upcoming"), cell: (r) => r.upcomingCount },
          {
            key: "report",
            header: t("phase8.reports.daily"),
            cell: (r) =>
              t(r.reportSubmitted ? "phase8.reports.status.submitted" : "phase8.reports.status.missing"),
          },
        ]}
      />
    </div>
  );
}

export function ProductivityCard({ admin = false }: { admin?: boolean }) {
  const session = useSession();
  const query = useQuery({
    queryKey: ["productivity", "card", session.data?.username, admin],
    queryFn: async () => {
      if (!admin) return (await api.productivity.mine({ period: "monthly" })).score;
      const rows = (await api.productivity.leaderboard({ period: "monthly" })).filter(
        (r) => r.score !== null,
      );
      return rows.length ? Math.round(rows.reduce((sum, r) => sum + r.score!, 0) / rows.length) : null;
    },
  });
  return (
    <GlassCard>
      <CardHeader
        title={t(admin ? "phase8.productivity.company" : "phase8.productivity.title")}
        subtitle={t("phase8.productivity.disclaimer")}
      />
      <p className="type-page">{query.data ?? t("phase8.productivity.noData")} / 100</p>
      <Button asChild variant="ghost" className="mt-3">
        <Link href={admin ? "/admin/leaderboards/" : "/me/leaderboards/"}>{t("nav.leaderboards")}</Link>
      </Button>
    </GlassCard>
  );
}
