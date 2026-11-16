"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { PointsBadge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { monthLabel } from "@/lib/logic/admin-c";
import type { MyData } from "@/lib/api/me-types";
import { formatBdt, formatDayMonth, formatSigned, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { pointsToBdt, toMinutes } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import {
  latePointsTip,
  minutesToTime,
  monthPoints,
  pointsChart,
  recentMonths,
  SALARY_HISTORY_MONTHS,
} from "./logic";
import { currentMoment, monthName, MyBoundary } from "./shared";
import { KpiReview } from "@/components/surface/kpi-review";

type HistoryFilter = "all" | "earned" | "deducted";

export function MyPointsScreen() {
  return <MyBoundary>{(data) => <Points data={data} />}</MyBoundary>;
}

function Points({ data }: { data: MyData }) {
  const now = currentMoment();
  const months = recentMonths(now.date, SALARY_HISTORY_MONTHS);
  const [month, setMonth] = useState(now.month);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const { employee, settings } = data;

  const current = monthPoints(data.points, month);
  const chart = pointsChart(data.points, months);
  const ranking = data.leaderboard.kpi.monthly;
  const myRank = ranking.find((row) => row.employee.id === employee.id);
  const tip = latePointsTip(monthPoints(data.points, now.month).entries, ranking, employee.id);
  const graceEnd = formatTime(minutesToTime(toMinutes(employee.officeStart) + settings.graceMinutes));
  const bdt = (points: number) => formatBdt(pointsToBdt(points, settings), true);

  const history = current.entries.filter((entry) => {
    if (filter === "earned") return entry.points > 0;
    if (filter === "deducted") return entry.points < 0;
    return true;
  });

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.rewards")}
        title={t("me.points.title")}
        subtitle={t("me.points.intro", { value: settings.pointValue })}
        actions={
          <Select
            className="w-48"
            aria-label={t("adminC.month")}
            value={month}
            onChange={setMonth}
            options={[...months].reverse().map((value) => ({ value, label: monthLabel(value) }))}
          />
        }
      />
      <KpiReview viewerId={employee.id} pointValue={settings.pointValue} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4 xl:gap-6">
        <GlassCard surface="tint" padding="sm">
          <p className="type-label text-white">{t("me.points.total")}</p>
          <p className="tabular mt-2 text-[28px] font-bold leading-9 text-success-text">
            {formatSigned(current.totals.net)}
          </p>
          <p className="tabular mt-2 text-xs text-body">
            {t("me.points.netOnSalary", { amount: bdt(current.totals.net) })}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="type-label">{t("me.points.earned")}</p>
          <p className="tabular mt-2 text-[28px] font-bold leading-9 text-success-text">
            {formatSigned(current.totals.earned)}
          </p>
          <p className="tabular mt-2 text-xs text-muted">
            {t("me.points.times", { count: current.earnedTimes })} · {bdt(current.totals.earned)}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="type-label">{t("me.points.deducted")}</p>
          <p className="tabular mt-2 text-[28px] font-bold leading-9 text-danger-text">
            {formatSigned(-current.totals.deducted)}
          </p>
          <p className="tabular mt-2 text-xs text-muted">
            {t("me.points.times", { count: current.deductedTimes })} · {bdt(-current.totals.deducted)}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="type-label">{t("work.rank")}</p>
          <p className="tabular mt-2 flex items-baseline gap-2 text-[28px] font-bold leading-9 text-white">
            #{myRank?.rank ?? "—"}
            <span className="text-sm font-medium text-muted">
              {t("me.dashboard.ofPeople", { count: ranking.length })}
            </span>
          </p>
          <Link
            href="/me/leaderboards/"
            className="mt-2 inline-block text-xs font-semibold text-sky-text hover:text-white"
          >
            {t("me.points.viewLeaderboard")}
          </Link>
        </GlassCard>
      </div>

      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <GlassCard>
          <CardHeader
            title={t("me.points.chartTitle")}
            subtitle={t("me.points.lastMonths", { count: months.length })}
            action={
              <ul className="flex gap-3 text-xs text-body">
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2 rounded-[3px] bg-success" />
                  {t("me.points.earned")}
                </li>
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2 rounded-[3px] bg-danger" />
                  {t("me.points.deducted")}
                </li>
              </ul>
            }
          />
          <PointsBarChart rows={chart} activeMonth={month} />
          {tip.lateCount > 0 && (
            <p className="mt-4 flex gap-2.5 border-t border-line-soft pt-4 text-[13px] leading-5 text-body">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-sky-text" />
              <span>
                {t("me.points.tipLates", { late: tip.lateCount, total: tip.deductionCount })}{" "}
                {t(tip.rankWithout < tip.currentRank ? "me.points.tipBetterRank" : "me.points.tipSameRank", {
                  time: graceEnd,
                  points: formatSigned(tip.netWithout),
                  rank: tip.rankWithout,
                })}
              </span>
            </p>
          )}
        </GlassCard>

        <GlassCard>
          <CardHeader
            className="items-center"
            title={t("me.points.history")}
            action={
              <SegmentedControl
                size="sm"
                aria-label={t("me.points.history")}
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: t("people.all") },
                  { value: "earned", label: t("me.points.earned") },
                  { value: "deducted", label: t("me.points.deducted") },
                ]}
              />
            }
          />
          {history.length === 0 && <p className="type-label py-8 text-center">{t("me.points.empty")}</p>}
          <ul>
            {history.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-3 border-b border-line-soft py-3 last:border-b-0"
              >
                <span className="type-label tabular hidden w-14 shrink-0 text-xs sm:block">
                  {formatDayMonth(entry.date)}
                </span>
                <PointsBadge points={entry.points} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">{entry.reason}</p>
                  {entry.adjustsEntryId && (
                    <p className="type-label text-xs">
                      {t("work.correctionFor", { id: entry.adjustsEntryId })}
                    </p>
                  )}
                  <p className="type-label text-xs">
                    <span className="sm:hidden">{formatDayMonth(entry.date)} · </span>
                    {entry.source.kind === "manual"
                      ? t("me.points.manualBy", { name: entry.source.by })
                      : t("me.points.ruleName", { name: entry.source.ruleName })}
                  </p>
                </div>
                <span
                  className={cn(
                    "tabular shrink-0 text-sm font-semibold",
                    entry.points > 0 ? "text-success-text" : "text-danger-text",
                  )}
                >
                  {bdt(entry.points)}
                </span>
              </li>
            ))}
          </ul>
        </GlassCard>
      </div>
    </>
  );
}

const CHART = { width: 320, height: 190, top: 22, bottom: 24, barWidth: 22, barGap: 5 };

/** Grouped bars per month: earned (green) next to deducted (red). Plain SVG, no chart library. */
function PointsBarChart({
  rows,
  activeMonth,
}: {
  rows: { month: string; earned: number; deducted: number }[];
  activeMonth: string;
}) {
  const highest = Math.max(1, ...rows.flatMap((row) => [row.earned, row.deducted]));
  const plotHeight = CHART.height - CHART.top - CHART.bottom;
  const baseline = CHART.top + plotHeight;
  const slot = CHART.width / rows.length;
  const barHeight = (value: number) => (value / highest) * plotHeight;
  const summary = rows
    .map((row) => `${monthName(row.month, "short")}: +${row.earned}, −${row.deducted}`)
    .join("; ");

  return (
    <svg
      viewBox={`0 0 ${CHART.width} ${CHART.height}`}
      role="img"
      aria-label={t("me.points.chartLabel", { summary })}
      className="w-full"
    >
      <defs>
        <linearGradient id="points-earned" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--color-success-text)" }} />
          <stop offset="1" style={{ stopColor: "var(--color-success)" }} />
        </linearGradient>
        <linearGradient id="points-deducted" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--color-danger-text)" }} />
          <stop offset="1" style={{ stopColor: "var(--color-danger)" }} />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((step) => (
        <line
          key={step}
          x1="0"
          x2={CHART.width}
          y1={baseline - plotHeight * step}
          y2={baseline - plotHeight * step}
          className="stroke-line-soft"
        />
      ))}
      {rows.map((row, index) => {
        const center = slot * index + slot / 2;
        const earnedX = center - CHART.barWidth - CHART.barGap / 2;
        const deductedX = center + CHART.barGap / 2;
        const earnedHeight = barHeight(row.earned);
        const deductedHeight = barHeight(row.deducted);
        return (
          <g key={row.month} className="tabular text-[11px] font-semibold">
            <rect
              x={earnedX}
              y={baseline - earnedHeight}
              width={CHART.barWidth}
              height={earnedHeight}
              rx="4"
              fill="url(#points-earned)"
            />
            <text
              x={earnedX + CHART.barWidth / 2}
              y={baseline - earnedHeight - 6}
              textAnchor="middle"
              className="fill-success-text"
            >
              +{row.earned}
            </text>
            <rect
              x={deductedX}
              y={baseline - deductedHeight}
              width={CHART.barWidth}
              height={deductedHeight}
              rx="4"
              fill="url(#points-deducted)"
            />
            <text
              x={deductedX + CHART.barWidth / 2}
              y={baseline - deductedHeight - 6}
              textAnchor="middle"
              className="fill-danger-text"
            >
              −{row.deducted}
            </text>
            <text
              x={center}
              y={CHART.height - 6}
              textAnchor="middle"
              className={cn("font-medium", row.month === activeMonth ? "fill-sky-text" : "fill-muted")}
            >
              {monthName(row.month, "short")}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
