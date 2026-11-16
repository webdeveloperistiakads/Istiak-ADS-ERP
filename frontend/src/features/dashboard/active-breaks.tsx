"use client";

import { Coffee } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/surface/badge";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import type { BreakEntry } from "@/lib/api/phase8-types";
import { formatDuration, formatTime } from "@/lib/format";
import { useActiveBreaks, useAllBreaks, useEndBreak, useLiveNow } from "@/lib/hooks/use-breaks";
import { t } from "@/lib/i18n";
import {
  breakSeconds,
  breakSecondsOnDate,
  dhakaDate,
  dhakaTime,
  formatClock,
  isOverLimit,
  toMinutesRounded,
} from "@/lib/logic/time";
import type { Employee } from "@/types";

/** Admin dashboard: who is on a break now, flagged after one hour, with "End break". */
export function ActiveBreaksCard({ employees }: { employees: Employee[] }) {
  const now = useLiveNow(true);
  const today = dhakaDate(now);
  const active = useActiveBreaks();
  const todays = useAllBreaks({ from: today, to: today });
  const [ending, setEnding] = useState<BreakEntry | null>(null);

  const nameOf = (entry: BreakEntry) =>
    employees.find((employee) => employee.id === entry.employeeId)?.fullName ?? entry.employeeId;
  const entries = active.data ?? [];
  const all = todays.data ?? [];
  const people = new Set(all.map((entry) => entry.employeeId)).size;
  // Each person's breaks are totalled on their own, then added up.
  const totalSeconds = [...new Set(all.map((entry) => entry.employeeId))]
    .map((id) =>
      breakSecondsOnDate(
        all.filter((entry) => entry.employeeId === id),
        today,
        now,
      ),
    )
    .reduce((sum, seconds) => sum + seconds, 0);

  return (
    <GlassCard className="min-w-0">
      <CardHeader
        title={t("phase8.lunch.activeTitle")}
        subtitle={t("phase8.lunch.companyToday", {
          time: formatDuration(toMinutesRounded(totalSeconds)),
          count: people,
        })}
      />
      {active.error && (
        <p role="alert" className="text-sm text-danger-text">
          {active.error.message}
        </p>
      )}
      {active.data && !entries.length && <p className="type-label py-2">{t("phase8.lunch.activeEmpty")}</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {entries.map((entry) => {
          const flagged = isOverLimit(entry, now);
          return (
            <li
              key={entry.id}
              className="flex flex-wrap items-center gap-3 rounded-card border border-line-soft p-3 data-[flagged=true]:border-warning/60"
              data-flagged={flagged}
            >
              <span className="glass-tint flex size-10 shrink-0 items-center justify-center text-sky-text">
                <Coffee className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-white">{nameOf(entry)}</p>
                <p className="type-label tabular text-xs">
                  {t("phase8.lunch.since", { time: formatTime(dhakaTime(entry.startedAt)) })} ·{" "}
                  {formatClock(breakSeconds(entry, now))}
                </p>
              </div>
              {flagged && <Badge tone="warning">{t("phase8.lunch.overHourFlag")}</Badge>}
              <Button size="sm" variant="secondary" onClick={() => setEnding(entry)}>
                {t("phase8.lunch.end")}
              </Button>
            </li>
          );
        })}
      </ul>
      <Dialog open={ending !== null} onOpenChange={(open) => !open && setEnding(null)}>
        {ending && <EndBreakDialog entry={ending} name={nameOf(ending)} close={() => setEnding(null)} />}
      </Dialog>
    </GlassCard>
  );
}

function EndBreakDialog({ entry, name, close }: { entry: BreakEntry; name: string; close: () => void }) {
  const end = useEndBreak();
  const toast = useToast();
  const [reason, setReason] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason.trim()) return;
    end.mutate(
      { id: entry.id, reason },
      {
        onSuccess: () => {
          toast({ title: t("phase8.lunch.endedToast"), tone: "success" });
          close();
        },
      },
    );
  }

  return (
    <DialogContent
      eyebrow={t("nav.lunchZone")}
      title={t("phase8.lunch.endTitle", { name })}
      description={t("phase8.lunch.since", { time: formatTime(dhakaTime(entry.startedAt)) })}
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field
          htmlFor="end-break-reason"
          label={t("work.reason")}
          required
          hint={t("phase8.lunch.endReasonHint")}
        >
          <Textarea
            id="end-break-reason"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {end.error && (
          <p role="alert" className="text-sm text-danger-text">
            {end.error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="danger" disabled={end.isPending || !reason.trim()}>
            {t("phase8.lunch.end")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
