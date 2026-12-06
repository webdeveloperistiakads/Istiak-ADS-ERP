"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Presentation, Sparkles } from "lucide-react";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge } from "@/components/surface/badge";
import { DatePicker } from "@/components/surface/date-picker";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { TimePicker } from "@/components/surface/time-picker";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { optimizeMeetingWithIris } from "@/lib/api/assistant";
import type { MeetingEntry } from "@/lib/api/phase8-types";
import { nowInstant } from "@/lib/clock";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { useMyMeetings, useSaveMeeting } from "@/lib/hooks/use-meetings";
import { t } from "@/lib/i18n";
import { meetingSeconds, meetingsOn, overlappingMeetings } from "@/lib/logic/meetings";
import { dhakaDate, dhakaTime, toMinutesRounded } from "@/lib/logic/time";
import { meetingSchema, type MeetingValues } from "@/lib/schemas/meetings";
import { MyBoundary } from "./shared";

export function MeetingsScreen() {
  // Days whose structured daily report is submitted are locked by the API (409).
  return (
    <MyBoundary>
      {(data) => (
        <Meetings lockedDates={data.reports.filter((r) => r.status === "submitted").map((r) => r.date)} />
      )}
    </MyBoundary>
  );
}

/** "11:30" → "10:30": one hour earlier, never before midnight. */
function hourBefore(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return `${String(Math.max(0, hours - 1)).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function Meetings({ lockedDates }: { lockedDates: string[] }) {
  const now = nowInstant();
  const today = dhakaDate(now);
  const [date, setDate] = useState(today);
  const [editing, setEditing] = useState<MeetingEntry | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const meetings = useMyMeetings({ from: date, to: date });
  const save = useSaveMeeting();
  const toast = useToast();

  const blank = (): MeetingValues => ({
    date,
    title: "",
    startTime: hourBefore(dhakaTime(now)),
    endTime: dhakaTime(now),
    note: "",
  });
  const form = useForm<MeetingValues>({ resolver: zodResolver(meetingSchema), defaultValues: blank() });
  const errors = form.formState.errors;
  const values = { ...blank(), ...useWatch({ control: form.control }) };

  const dayMeetings = meetingsOn(meetings.data ?? [], date);
  const clashes =
    values.date === date ? overlappingMeetings(dayMeetings, { ...values, id: editing?.id }) : [];
  const locked = lockedDates.includes(date);
  const totalMinutes = toMinutesRounded(meetingSeconds(dayMeetings));

  async function handleOptimizeMeeting() {
    const currentTitle = form.getValues("title");
    const currentNote = form.getValues("note") ?? "";
    if (!currentTitle.trim() && !currentNote.trim()) return;

    setOptimizing(true);
    try {
      const result = await optimizeMeetingWithIris({
        title: currentTitle,
        note: currentNote,
        date: form.getValues("date"),
        startTime: form.getValues("startTime"),
        endTime: form.getValues("endTime"),
      });
      form.setValue("title", result.title, { shouldValidate: true });
      if (result.note) form.setValue("note", result.note);
      setAiSuggestion(result.explanation);
    } catch {
      // Gracefully continue
    } finally {
      setOptimizing(false);
    }
  }

  function changeDate(next: string) {
    setDate(next);
    setEditing(null);
    form.reset({ ...blank(), date: next });
  }

  function startEdit(meeting: MeetingEntry) {
    setEditing(meeting);
    form.reset({
      id: meeting.id,
      date: meeting.date,
      title: meeting.title,
      startTime: dhakaTime(meeting.startAt),
      endTime: dhakaTime(meeting.endAt),
      note: meeting.note ?? "",
    });
  }

  function cancelEdit() {
    setEditing(null);
    form.reset(blank());
  }

  function submit(input: MeetingValues) {
    save.mutate(input, {
      onSuccess: () => {
        toast({ title: t("phase8.meetings.saved"), tone: "success" });
        setEditing(null);
        form.reset(blank());
      },
    });
  }

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.zones")}
        title={t("phase8.meetings.title")}
        subtitle={t("phase8.meetings.intro")}
      />
      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <GlassCard>
          <CardHeader title={t(editing ? "phase8.meetings.edit" : "phase8.meetings.log")} />
          <form noValidate className="flex flex-col gap-4" onSubmit={form.handleSubmit(submit)}>
            <div className="flex items-center justify-between rounded-card border border-sky/30 bg-sky/10 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-sky-400" />
                <span className="font-medium text-sky-200">Istiak AI Meeting Assistant</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 text-xs"
                disabled={optimizing}
                onClick={handleOptimizeMeeting}
              >
                {optimizing ? "Analyzing with Istiak AI..." : "✨ Optimize with Istiak AI"}
              </Button>
            </div>
            {aiSuggestion && (
              <p className="rounded-card border border-sky/40 bg-sky/5 p-2.5 text-xs text-sky-300">
                💡 {aiSuggestion}
              </p>
            )}
            <Field htmlFor="meeting-date" label={t("phase8.meetings.date")} required>
              <DatePicker id="meeting-date" max={today} value={date} onChange={changeDate} />
            </Field>
            <Field
              htmlFor="meeting-title"
              label={t("phase8.meetings.name")}
              required
              error={errors.title?.message}
            >
              <Input
                id="meeting-title"
                maxLength={200}
                aria-invalid={Boolean(errors.title)}
                {...form.register("title")}
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field htmlFor="meeting-start" label={t("phase8.meetings.start")} required>
                <Controller
                  control={form.control}
                  name="startTime"
                  render={({ field }) => (
                    <TimePicker id="meeting-start" value={field.value} onChange={field.onChange} />
                  )}
                />
              </Field>
              <Field
                htmlFor="meeting-end"
                label={t("phase8.meetings.end")}
                required
                error={errors.endTime?.message}
              >
                <Controller
                  control={form.control}
                  name="endTime"
                  render={({ field }) => (
                    <TimePicker
                      id="meeting-end"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={Boolean(errors.endTime)}
                    />
                  )}
                />
              </Field>
            </div>
            <Field htmlFor="meeting-note" label={t("phase8.meetings.note")} error={errors.note?.message}>
              <Textarea id="meeting-note" maxLength={1000} {...form.register("note")} />
            </Field>
            {clashes.map((meeting) => (
              <p
                key={meeting.id}
                role="status"
                className="rounded-button border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-text"
              >
                {t("phase8.meetings.overlapWarning", { title: meeting.title })}
              </p>
            ))}
            {locked && <p className="text-sm text-warning-text">{t("phase8.meetings.locked")}</p>}
            {save.error && (
              <p role="alert" className="text-sm text-danger-text">
                {save.error.message}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2.5">
              {editing && (
                <Button variant="secondary" onClick={cancelEdit}>
                  {t("common.cancel")}
                </Button>
              )}
              <Button type="submit" disabled={save.isPending || locked}>
                <Presentation />
                {t("phase8.meetings.save")}
              </Button>
            </div>
          </form>
        </GlassCard>

        <GlassCard>
          <CardHeader
            title={t("phase8.meetings.list")}
            subtitle={`${formatDate(date)} · ${t(
              dayMeetings.length === 1 ? "phase8.meetings.totalOne" : "phase8.meetings.total",
              { count: dayMeetings.length, time: formatDuration(totalMinutes) },
            )}`}
          />
          {meetings.error && <QueryState error={meetings.error} retry={() => void meetings.refetch()} />}
          {meetings.data && !dayMeetings.length && (
            <EmptyState icon={<Presentation />} title={t("phase8.meetings.empty")} />
          )}
          <ol className="flex flex-col gap-3">
            {dayMeetings.map((meeting, index) => (
              <li key={meeting.id} className="flex gap-3 rounded-card border border-line-soft p-4">
                <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-sky/15 text-xs font-bold text-sky-text">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-white">{meeting.title}</p>
                    {locked ? (
                      <Badge tone="neutral">{t("phase8.meetings.lockedBadge")}</Badge>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => startEdit(meeting)}>
                        <Pencil />
                        {t("phase8.meetings.edit")}
                      </Button>
                    )}
                  </div>
                  <p className="type-label tabular">
                    {formatTime(dhakaTime(meeting.startAt))} – {formatTime(dhakaTime(meeting.endAt))}
                  </p>
                  {meeting.note && <p className="type-body mt-2 whitespace-pre-wrap">{meeting.note}</p>}
                </div>
              </li>
            ))}
          </ol>
        </GlassCard>
      </div>
    </>
  );
}
