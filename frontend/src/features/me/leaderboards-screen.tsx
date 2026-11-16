"use client";

import { Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { LeaderboardPodium, LeaderboardTable } from "@/components/surface/leaderboards";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { ProductivityBoard } from "@/components/surface/productivity";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { monthLabel } from "@/lib/logic/admin-c";
import type { LeaderboardMetric, LeaderboardPeriod, MyData } from "@/lib/api/me-types";
import type { RankedEmployee } from "@/lib/api/work-types";
import { formatSigned } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { currentMoment, MyBoundary, rankChange } from "./shared";

export function MyLeaderboardsScreen() {
  return <MyBoundary>{(data) => <Leaderboards data={data} />}</MyBoundary>;
}

function Leaderboards({ data }: { data: MyData }) {
  const now = currentMoment();
  const [period, setPeriod] = useState<LeaderboardPeriod>("monthly");
  const [metric, setMetric] = useState<LeaderboardMetric>("kpi");
  const productivity = metric === "productivity";
  const rows = data.leaderboard[metric][period];
  const myId = data.employee.id;
  const average = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.value, 0) / rows.length) : 0;
  const periodLabel = {
    weekly: t("work.weekly"),
    monthly: monthLabel(now.month),
    all: t("work.allTime"),
  }[period];

  return (
    <>
      <PageHeader
        breadcrumb={t("me.leaderboards.breadcrumb")}
        title={t("nav.leaderboards")}
        subtitle={t(productivity ? "me.leaderboards.productivityIntro" : "me.leaderboards.kpiIntro")}
        actions={
          <SegmentedControl
            aria-label={t("work.period")}
            value={period}
            onChange={setPeriod}
            options={[
              { value: "weekly", label: t("work.weekly") },
              { value: "monthly", label: t("work.monthly") },
              { value: "all", label: t("work.allTime") },
            ]}
          />
        }
      />

      <Tabs value={metric} onValueChange={(value) => setMetric(value as LeaderboardMetric)}>
        <TabsList aria-label={t("work.metric")}>
          <TabsTrigger value="kpi">
            <Star className="size-4" />
            {t("work.kpi")}
          </TabsTrigger>
          <TabsTrigger value="productivity">
            <Sparkles className="size-4" />
            {t("work.productivity")}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {productivity ? (
        <ProductivityBoard period={period} departments={data.departments} />
      ) : (
        <>
          <GlassCard surface="tint" className="overflow-hidden pb-0">
            <CardHeader
              title={t(productivity ? "work.productive" : "work.top")}
              subtitle={<span className="type-eyebrow">{periodLabel}</span>}
              action={
                <span className="type-label">
                  {productivity
                    ? t("work.average", { score: average })
                    : t("work.ranked", { count: rows.length })}
                </span>
              }
            />
            <LeaderboardPodium
              rows={rows.slice(0, 3)}
              departments={data.departments}
              productivity={productivity}
            />
          </GlassCard>

          <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1fr)_300px]">
            <GlassCard padding="none" className="min-w-0">
              <LeaderboardTable
                maximum={Math.max(1, ...rows.map((row) => Math.abs(row.value)))}
                rows={rows.slice(3)}
                departments={data.departments}
                productivity={productivity}
                highlightId={myId}
              />
            </GlassCard>
            <PositionCard
              rows={rows}
              myId={myId}
              fullName={data.employee.fullName}
              tone={data.employee.avatarTone}
              productivity={productivity}
            />
          </div>
        </>
      )}
    </>
  );
}

function PositionCard({
  rows,
  myId,
  fullName,
  tone,
  productivity,
}: {
  rows: RankedEmployee[];
  myId: string;
  fullName: string;
  tone: MyData["employee"]["avatarTone"];
  productivity: boolean;
}) {
  const mine = rows.find((row) => row.employee.id === myId);
  if (!mine) return null;
  const ahead = rows.find((row) => row.rank === mine.rank - 1);
  const change = rankChange(mine.rank, mine.previousRank);
  const gap = ahead ? ahead.value - mine.value : 0;
  const value = productivity
    ? t("me.leaderboards.score", { score: mine.value })
    : t("me.leaderboards.points", { points: formatSigned(mine.value) });
  const moved = change.moved
    ? `${change.arrow} ${t(Math.abs(change.moved) === 1 ? "me.dashboard.place" : "me.dashboard.places", { count: Math.abs(change.moved) })}`
    : t("me.dashboard.sameRank");

  let advice = t("me.leaderboards.first");
  if (ahead && gap === 0) advice = t("me.leaderboards.tied", { rank: ahead.rank });
  if (ahead && gap > 0) {
    advice = t(productivity ? "me.leaderboards.behindScore" : "me.leaderboards.behindPoints", {
      gap,
      rank: ahead.rank,
    });
  }

  return (
    <GlassCard surface="tint">
      <p className="type-eyebrow">{t("me.leaderboards.yourPosition")}</p>
      <div className="mt-3 flex items-center gap-3 border-b border-line-soft pb-4">
        <Avatar name={fullName} tone={tone} size="lg" />
        <div>
          <p className="tabular text-2xl font-bold text-white">#{mine.rank}</p>
          <p className="tabular text-xs text-body">
            {value} · <span className={cn(change.tone)}>{moved}</span>
          </p>
        </div>
      </div>
      <p className="mt-4 text-[13px] leading-5 text-body">{advice}</p>
      {!productivity && (
        <Button asChild variant="secondary" className="mt-4 w-full">
          <Link href="/me/points/">{t("me.leaderboards.seeMyPoints")}</Link>
        </Button>
      )}
    </GlassCard>
  );
}
