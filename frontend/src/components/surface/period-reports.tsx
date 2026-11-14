"use client";

import { formatShortDate } from "@/lib/format";

import { useState } from "react";
import { DatePicker } from "./date-picker";
import { Field } from "./field";
import { GlassCard, CardHeader } from "./glass-card";
import { QueryState } from "./query-state";
import { DailyPdfButton, ReportView, usePdfDownload } from "./report-view";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { EmployeeReport, PeriodReport } from "@/lib/api/phase8-types";
import { useAllReports, useMyReports, usePeriodActions } from "@/lib/hooks/use-reports";
import { nowInstant, todayDate } from "@/lib/clock";
import { addDays, formatDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { periodRange } from "@/lib/logic/period-reports";
import { periodReportPdf } from "@/lib/reports/pdf-content";

export function PeriodReports({ kind, admin = false }: { kind: "weekly" | "monthly"; admin?: boolean }) {
  const previous = periodRange(kind, addDays(periodRange(kind, todayDate()).from, -1));
  const [date, setDate] = useState(previous.from);
  const range = periodRange(kind, date);
  const query = { kind, from: range.from, to: range.to };
  const mine = useMyReports(query, !admin);
  const all = useAllReports(query, admin);
  const result = admin ? all : mine;
  const actions = usePeriodActions();
  const [selected, setSelected] = useState<EmployeeReport | null>(null);
  const [confirm, setConfirm] = useState(false);
  const report = result.data?.items.find((r): r is PeriodReport => r.kind === kind && r.from === range.from);
  const open = range.to >= todayDate();
  const error = actions.generate.error;
  return (
    <>
      <GlassCard>
        <CardHeader title={t(`phase8.period.${kind}Title`)} subtitle={t("phase8.period.intro")} />
        <DatePicker aria-label={t("phase8.reports.date")} value={date} onChange={setDate} />
        <p className="type-label my-3">
          {formatDate(range.from)} – {formatDate(range.to)}
        </p>
        {open && <p className="type-label">{t("phase8.period.available", { date: range.to })}</p>}
        {!admin && !open && report?.status !== "submitted" && (
          <Button
            disabled={actions.generate.isPending}
            onClick={() => (report ? setConfirm(true) : actions.generate.mutate({ kind, from: range.from }))}
          >
            {t(report ? "phase8.period.regenerate" : "phase8.period.generate")}
          </Button>
        )}
        {error && (
          <p className="mt-3 text-danger-text" role="alert">
            {error.message}
          </p>
        )}
      </GlassCard>
      {result.error && <QueryState error={result.error} retry={() => void result.refetch()} />}
      {!result.data && !result.error && <QueryState />}
      {!admin && report?.status === "draft" && (
        <PeriodEditor key={`${report.id}:${report.sourceVersion}`} report={report} />
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {result.data?.items
          .filter((r) => admin || r.status === "submitted")
          .map((r) => (
            <GlassCard key={r.id}>
              <CardHeader
                title={r.nameSnapshot}
                subtitle={`${formatShortDate(r.kind === "daily" ? r.date : r.from)} · ${t("phase8.reports.status.submitted")}`}
              />
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setSelected(r)}>
                  {t("phase8.reports.view")}
                </Button>
                <DailyPdfButton report={r} />
              </div>
            </GlassCard>
          ))}
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent title={t("phase8.period.regenerate")} description={t("phase8.period.replace")}>
          <Button
            onClick={() => {
              setConfirm(false);
              actions.generate.mutate({ kind, from: range.from, regenerate: true });
            }}
          >
            {t("phase8.period.regenerate")}
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(selected)} onOpenChange={() => setSelected(null)}>
        {selected && (
          <DialogContent title={selected.nameSnapshot}>
            <ReportView report={selected} />
            <DailyPdfButton report={selected} />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function PeriodEditor({ report }: { report: PeriodReport }) {
  const [sections, setSections] = useState(report.editedSummary);
  const [reviewed, setReviewed] = useState(report.reviewed);
  const [acknowledgedIncomplete, setIncomplete] = useState(report.acknowledgedIncomplete);
  const actions = usePeriodActions();
  const pdf = usePdfDownload();
  const input = { editedSummary: sections, reviewed, acknowledgedIncomplete };
  async function submit() {
    try {
      await actions.save.mutateAsync({ id: report.id, input });
      const locked = await actions.submit.mutateAsync(report.id);
      await pdf.download(periodReportPdf(locked, nowInstant()));
    } catch {
      /* Mutation errors are rendered below. */
    }
  }
  const error = actions.save.error ?? actions.submit.error;
  return (
    <GlassCard>
      <CardHeader
        title={t("phase8.reports.draft")}
        subtitle={t("phase8.period.coverage", {
          submitted: report.coverage.submitted,
          expected: report.coverage.expected,
        })}
      />
      <div className="grid gap-5 md:grid-cols-2">
        {sections.map((section, index) => (
          <Field key={section.id} htmlFor={`period-${section.id}`} label={section.heading}>
            <Textarea
              id={`period-${section.id}`}
              rows={5}
              value={section.lines.join("\n")}
              onChange={(e) =>
                setSections(
                  sections.map((s, i) => (i === index ? { ...s, lines: e.target.value.split("\n") } : s)),
                )
              }
            />
          </Field>
        ))}
      </div>
      <div className="my-5 flex flex-col gap-3">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <Input
            type="checkbox"
            checked={reviewed}
            className="size-5"
            onChange={(e) => setReviewed(e.target.checked)}
          />
          {t("phase8.period.review")}
        </label>
        {report.coverage.missingDates.length > 0 && (
          <>
            <p className="type-label">
              {t("phase8.period.missing", { dates: report.coverage.missingDates.join(", ") })}
            </p>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <Input
                type="checkbox"
                checked={acknowledgedIncomplete}
                className="size-5"
                onChange={(e) => setIncomplete(e.target.checked)}
              />
              {t("phase8.period.acknowledge")}
            </label>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="mb-3 text-danger-text">
          {error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          disabled={actions.save.isPending}
          onClick={() => actions.save.mutate({ id: report.id, input })}
        >
          {t("phase8.reports.saveDraft")}
        </Button>
        <Button
          disabled={actions.save.isPending || actions.submit.isPending || pdf.busy}
          onClick={() => void submit()}
        >
          {t(`phase8.period.submit${report.kind === "weekly" ? "Weekly" : "Monthly"}`)}
        </Button>
      </div>
    </GlassCard>
  );
}
