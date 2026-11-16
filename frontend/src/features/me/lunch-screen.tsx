"use client";

import { Coffee } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge } from "@/components/surface/badge";
import { EmptyState } from "@/components/surface/empty-state";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { Button } from "@/components/ui/button";
import type { MyData } from "@/lib/api/me-types";
import type { BreakEntry } from "@/lib/api/phase8-types";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { useLiveNow, useMyBreaks, useStartBreak } from "@/lib/hooks/use-breaks";
import { useMyMeetings } from "@/lib/hooks/use-meetings";
import { t } from "@/lib/i18n";
import {
  breakSeconds,
  dhakaDate,
  dhakaTime,
  formatClock,
  timeTotals,
  toMinutesRounded,
} from "@/lib/logic/time";
import { MyBoundary } from "./shared";

export function LunchScreen() {
  return <MyBoundary>{(data) => <Lunch data={data} />}</MyBoundary>;
}

/** Today's working time for the signed-in employee: office time minus breaks. */
export function useTodayTime(data: MyData) {
  const now = useLiveNow(true);
  const today = dhakaDate(now);
  const range = { from: today, to: today };
  const breaks = useMyBreaks(range);
  const meetings = useMyMeetings(range);
  const totals = timeTotals({
    date: today,
    record: data.attendance.find((record) => record.date === today && record.status !== "leave"),
    breaks: breaks.data ?? [],
    meetings: meetings.data ?? [],
    now,
  });
  return { now, today, breaks, totals };
}

function Lunch({ data }: { data: MyData }) {
  const { now, today, breaks, totals } = useTodayTime(data);
  const start = useStartBreak();
  const entries = breaks.data ?? [];
  const running = entries.some((entry) => !entry.endedAt);

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.zones")}
        title={t("nav.lunchZone")}
        subtitle={t("phase8.lunch.intro")}
        actions={
          <Button size="lg" disabled={start.isPending || running} onClick={() => start.mutate()}>
            <Coffee />
            {t("phase8.lunch.start")}
          </Button>
        }
      />
      {start.error && (
        <p role="alert" className="text-sm text-danger-text">
          {start.error.message}
        </p>
      )}

      <div className="grid gap-6 sm:grid-cols-2">
        <TimeStat
          label={t("phase8.lunch.breakToday")}
          seconds={totals.breakSeconds}
          hint={t("phase8.lunch.breakHint")}
        />
        <TimeStat
          label={t("phase8.lunch.workingTime")}
          seconds={totals.workingSeconds}
          hint={t("phase8.lunch.workingHint")}
        />
      </div>

      <GlassCard>
        <CardHeader title={t("phase8.lunch.today")} subtitle={formatDate(today)} />
        {breaks.error && <QueryState error={breaks.error} retry={() => void breaks.refetch()} />}
        {breaks.data && !entries.length && <EmptyState icon={<Coffee />} title={t("phase8.lunch.empty")} />}
        <ol className="flex flex-col gap-3">
          {entries.map((entry, index) => (
            <BreakRow key={entry.id} entry={entry} index={index + 1} now={now} />
          ))}
        </ol>
      </GlassCard>
    </>
  );
}

function TimeStat({ label, seconds, hint }: { label: string; seconds: number; hint: string }) {
  return (
    <GlassCard padding="sm">
      <p className="type-label">{label}</p>
      <p className="tabular mt-1 text-3xl font-bold tracking-tight text-white">
        {formatDuration(toMinutesRounded(seconds))}
      </p>
      <p className="type-label mt-1 text-xs">{hint}</p>
    </GlassCard>
  );
}

function BreakRow({ entry, index, now }: { entry: BreakEntry; index: number; now: string }) {
  const end = entry.endedAt ? formatTime(dhakaTime(entry.endedAt)) : t("phase8.lunch.running");
  return (
    <li className="flex items-center gap-3 rounded-card border border-line-soft p-4">
      <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-sky/15 text-xs font-bold text-sky-text">
        {index}
      </span>
      <div className="min-w-0 flex-1">
        <p className="tabular font-semibold text-white">
          {formatTime(dhakaTime(entry.startedAt))} – {end}
        </p>
        {entry.endReason && (
          <p className="type-label">{t("phase8.lunch.endedByAdmin", { reason: entry.endReason })}</p>
        )}
      </div>
      {!entry.endedAt && <Badge tone="warning">{t("phase8.lunch.running")}</Badge>}
      <span className="tabular text-sm font-semibold text-white">
        {formatClock(breakSeconds(entry, now))}
      </span>
    </li>
  );
}

/** Dashboard shortcut: break and working time today, with a link to the Lunch Zone. */
export function LunchZoneCard({ data }: { data: MyData }) {
  const { totals } = useTodayTime(data);
  return (
    <GlassCard className="flex flex-wrap items-center gap-x-8 gap-y-4">
      <span className="glass-tint flex size-12 shrink-0 items-center justify-center text-sky-text">
        <Coffee className="size-5" />
      </span>
      <div>
        <p className="type-label">{t("phase8.lunch.breakToday")}</p>
        <p className="tabular text-2xl font-bold text-white">
          {formatDuration(toMinutesRounded(totals.breakSeconds))}
        </p>
      </div>
      <div>
        <p className="type-label">{t("phase8.lunch.workingTime")}</p>
        <p className="tabular text-2xl font-bold text-white">
          {formatDuration(toMinutesRounded(totals.workingSeconds))}
        </p>
        <p className="type-label text-xs">{t("phase8.lunch.workingHint")}</p>
      </div>
      <Button asChild variant="secondary" className="ml-auto">
        <Link href="/me/lunch/">{t("phase8.lunch.open")}</Link>
      </Button>
    </GlassCard>
  );
}
