"use client";

import { ChevronLeft, ChevronRight, Eye, FileText, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { DataTable } from "@/components/surface/data-table";
import { DatePicker } from "@/components/surface/date-picker";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { PeriodReports } from "@/components/surface/period-reports";
import {
  DailyPdfButton,
  DailyReportView,
  ReportLinkDialog,
  ReportStatusBadge,
  ReportTime,
  usePdfDownload,
} from "@/components/surface/report-view";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import type { MyData } from "@/lib/api/me-types";
import type { DailyReportV2, ReportItem } from "@/lib/api/phase8-types";
import { nowInstant, todayDate } from "@/lib/clock";
import { formatDate } from "@/lib/format";
import { useDailyDraft, useSaveDailyDraft, useSubmitDaily } from "@/lib/hooks/use-reports";
import { t } from "@/lib/i18n";
import { monthLabel } from "@/lib/logic/admin-c";
import { monthDates } from "@/lib/logic/leave";
import { shiftMonth } from "@/lib/logic/me";
import {
  historyCounts,
  MAX_ITEM_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_REPORT_ITEMS,
  reportHistory,
} from "@/lib/logic/reports";
import { formatInstant, dailyReportPdf } from "@/lib/reports/pdf-content";
import { MyBoundary } from "./shared";

type Tab = "daily" | "weekly" | "monthly" | "history";

export function MyReportScreen() {
  return <MyBoundary>{(data) => <Reports data={data} />}</MyBoundary>;
}

function Reports({ data }: { data: MyData }) {
  const [tab, setTab] = useState<Tab>("daily");
  return (
    <>
      <ReportLinkDialog />
      <PageHeader
        breadcrumb={t("nav.daily")}
        title={t("phase8.reports.title")}
        subtitle={t("phase8.reports.intro")}
        actions={
          <SegmentedControl
            aria-label={t("phase8.reports.tabs")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "daily", label: t("phase8.reports.daily") },
              { value: "weekly", label: t("phase8.reports.weekly") },
              { value: "monthly", label: t("phase8.reports.monthly") },
              { value: "history", label: t("phase8.reports.history") },
            ]}
          />
        }
      />
      {tab === "daily" ? (
        <DailyTab data={data} />
      ) : tab === "history" ? (
        <HistoryTab data={data} />
      ) : (
        <PeriodReports key={tab} kind={tab} />
      )}
    </>
  );
}

function DailyTab({ data }: { data: MyData }) {
  const today = todayDate();
  const [date, setDate] = useState(today);
  const draft = useDailyDraft(date);

  return (
    <>
      <GlassCard surface="tint" className="grid gap-4 sm:grid-cols-3">
        <Field htmlFor="report-name" label={t("phase8.reports.employee")}>
          <Input id="report-name" readOnly value={data.employee.fullName} />
        </Field>
        <Field htmlFor="report-role" label={t("phase8.reports.role")}>
          <Input id="report-role" readOnly value={data.roleName} />
        </Field>
        <Field htmlFor="report-date" label={t("phase8.reports.date")}>
          <DatePicker
            id="report-date"
            min={data.employee.joiningDate}
            max={today}
            value={date}
            onChange={setDate}
          />
        </Field>
      </GlassCard>
      {draft.error && <QueryState error={draft.error} retry={() => void draft.refetch()} />}
      {!draft.data && !draft.error && <QueryState />}
      {draft.data?.status === "submitted" && (
        <GlassCard>
          <CardHeader
            title={t("phase8.reports.viewTitle", { date: formatDate(draft.data.date) })}
            action={<DailyPdfButton report={draft.data} />}
          />
          <DailyReportView report={draft.data} />
        </GlassCard>
      )}
      {draft.data?.status === "draft" && (
        // A new key resets the form when the date or the saved draft changes.
        <DraftForm key={`${draft.data.id}:${draft.data.sourceVersion}`} draft={draft.data} />
      )}
    </>
  );
}

function DraftForm({ draft }: { draft: DailyReportV2 }) {
  const [done, setDone] = useState(draft.done);
  const [upcoming, setUpcoming] = useState(draft.upcoming);
  const [dayNote, setDayNote] = useState(draft.dayNote);
  const save = useSaveDailyDraft();
  const submit = useSubmitDaily();
  const pdf = usePdfDownload();
  const toast = useToast();
  const input = { date: draft.date, done, upcoming, dayNote };
  const pending = save.isPending || submit.isPending || pdf.busy;
  const error = submit.error ?? save.error;

  function saveDraft() {
    save.mutate(input, {
      onSuccess: () => toast({ title: t("phase8.reports.draftSaved"), tone: "success" }),
    });
  }

  // One click: lock the report, then build the PDF with jsPDF and download it.
  async function submitReport() {
    try {
      // Invalidation replaces this draft with its locked view. Await the promise
      // so downloading survives that unmount; observer callbacks do not.
      const report = await submit.mutateAsync(input);
      toast({
        title: t("phase8.reports.submitted"),
        description: t("phase8.reports.submittedBody"),
        tone: "success",
      });
      await pdf.download(dailyReportPdf(report, nowInstant()));
    } catch {
      // The mutation exposes its validation/storage error beside the form.
    }
  }

  return (
    <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        <ItemList
          id="done"
          title={t("phase8.reports.done")}
          hint={t("phase8.reports.doneHint")}
          addLabel={t("phase8.reports.addDone")}
          empty={t("phase8.reports.noDone")}
          items={done}
          onChange={setDone}
        />
        <ItemList
          id="upcoming"
          title={t("phase8.reports.upcoming")}
          hint={t("phase8.reports.upcomingHint")}
          addLabel={t("phase8.reports.addUpcoming")}
          empty={t("phase8.reports.noUpcoming")}
          items={upcoming}
          onChange={setUpcoming}
        />
      </div>
      <div className="flex flex-col gap-6">
        <GlassCard>
          <CardHeader title={t("phase8.reports.time")} subtitle={t("phase8.reports.automatic")} />
          <ReportTime time={draft.time} />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/me/meetings/">{t("phase8.reports.openMeetings")}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/me/lunch/">{t("phase8.reports.openLunch")}</Link>
            </Button>
          </div>
        </GlassCard>
        <GlassCard>
          <Field htmlFor="report-note" label={t("phase8.reports.noteOptional")}>
            <Textarea
              id="report-note"
              rows={4}
              maxLength={MAX_NOTE_LENGTH}
              value={dayNote}
              onChange={(event) => setDayNote(event.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="mt-3 text-sm text-danger-text">
              {error.message}
            </p>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2.5">
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() =>
                void pdf.download(dailyReportPdf({ ...draft, done, upcoming, dayNote }, nowInstant()))
              }
            >
              {t("phase8.reports.previewPdf")}
            </Button>
            <Button variant="secondary" disabled={pending} onClick={saveDraft}>
              {t("phase8.reports.saveDraft")}
            </Button>
            <Button disabled={pending} onClick={submitReport}>
              <Send />
              {t("phase8.reports.submit")}
            </Button>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

interface ItemListProps {
  id: string;
  title: string;
  hint: string;
  addLabel: string;
  empty: string;
  items: ReportItem[];
  onChange: (items: ReportItem[]) => void;
}

/** An editable numbered list: change the text, add a line, remove a line. */
function ItemList({ id, title, hint, addLabel, empty, items, onChange }: ItemListProps) {
  function setText(itemId: string, text: string) {
    onChange(items.map((item) => (item.id === itemId ? { ...item, text } : item)));
  }

  function add() {
    onChange([...items, { id: `new:${crypto.randomUUID()}`, text: "" }]);
  }

  return (
    <GlassCard>
      <CardHeader title={title} subtitle={hint} />
      {!items.length && <p className="type-label mb-3">{empty}</p>}
      <ol className="flex flex-col gap-2.5">
        {items.map((item, index) => (
          <li key={item.id} className="flex items-center gap-2.5">
            <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-sky/15 text-xs font-bold text-sky-text">
              {index + 1}
            </span>
            <Input
              id={`${id}-item-${index + 1}`}
              aria-label={t("phase8.reports.item", { list: title, number: index + 1 })}
              maxLength={MAX_ITEM_LENGTH}
              value={item.text}
              onChange={(event) => setText(item.id, event.target.value)}
            />
            <Button
              variant="secondary"
              size="icon"
              aria-label={t("phase8.reports.remove", { list: title, number: index + 1 })}
              onClick={() => onChange(items.filter((other) => other.id !== item.id))}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ol>
      <Button
        variant="ghost"
        size="sm"
        className="mt-3"
        disabled={items.length >= MAX_REPORT_ITEMS}
        onClick={add}
      >
        <Plus />
        {addLabel}
      </Button>
    </GlassCard>
  );
}

function HistoryTab({ data }: { data: MyData }) {
  const today = todayDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [viewing, setViewing] = useState<DailyReportV2 | null>(null);
  const dates = monthDates(month);
  const rows = reportHistory(
    data.employee,
    data.attendance,
    data.reports,
    { from: dates[0], to: dates[dates.length - 1] },
    today,
  );
  const counts = historyCounts(rows);

  return (
    <>
      <GlassCard padding="none" className="min-w-0 overflow-hidden">
        <CardHeader
          className="mb-0 flex-col p-[22px] sm:flex-row sm:items-center"
          title={t("phase8.reports.pastReports")}
          subtitle={`${t("phase8.reports.status.submitted")} ${counts.submitted} · ${t("phase8.reports.status.late")} ${counts.late} · ${t(
            "phase8.reports.status.missing",
          )} ${counts.missing}`}
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label={t("common.previousMonth")}
                onClick={() => setMonth(shiftMonth(month, -1))}
              >
                <ChevronLeft />
              </Button>
              <p aria-live="polite" className="min-w-32 text-center text-sm font-semibold text-white">
                {monthLabel(month)}
              </p>
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label={t("common.nextMonth")}
                disabled={month >= today.slice(0, 7)}
                onClick={() => setMonth(shiftMonth(month, 1))}
              >
                <ChevronRight />
              </Button>
            </div>
          }
        />
        {!rows.length && <EmptyState icon={<FileText />} title={t("phase8.reports.noHistory")} />}
        {rows.length > 0 && (
          <DataTable
            caption={t("phase8.reports.pastReports")}
            rows={rows}
            rowKey={(row) => row.date}
            columns={[
              { key: "date", header: t("phase8.reports.date"), cell: (row) => formatDate(row.date) },
              {
                key: "status",
                header: t("common.status"),
                cell: (row) => <ReportStatusBadge status={row.status} />,
              },
              {
                key: "submitted",
                header: t("phase8.reports.status.submitted"),
                cell: (row) => (row.report?.submittedAt ? formatInstant(row.report.submittedAt) : "—"),
              },
              {
                key: "actions",
                header: t("people.actions"),
                cell: (row) =>
                  row.report ? (
                    <div className="flex flex-wrap gap-2 py-2">
                      <Button variant="secondary" size="sm" onClick={() => setViewing(row.report!)}>
                        <Eye />
                        {t("phase8.reports.view")}
                      </Button>
                      <DailyPdfButton report={row.report} />
                    </div>
                  ) : (
                    "—"
                  ),
              },
            ]}
          />
        )}
      </GlassCard>
      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        {viewing && (
          <DialogContent
            className="max-w-[640px]"
            title={t("phase8.reports.viewTitle", { date: formatDate(viewing.date) })}
          >
            <DailyReportView report={viewing} />
            <div className="mt-5 flex justify-end">
              <DailyPdfButton report={viewing} />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
