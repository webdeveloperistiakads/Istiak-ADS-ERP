"use client";

import { Check, Eye, Minus, Upload, X } from "lucide-react";
import * as React from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge, type BadgeTone } from "@/components/surface/badge";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { ProgressBar } from "@/components/surface/progress-bar";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { DailyReport } from "@/lib/api/admin-c-types";
import type { MyData } from "@/lib/api/me-types";
import { formatDayMonth, formatDuration, formatShortDate, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { toMinutes } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { useMyCommand } from "./hooks";
import {
  bytesToMb,
  type MyReportRow,
  type MyReportStatus,
  pastReportRows,
  recentMonths,
  reportFileName,
  reportTotals,
  SALARY_HISTORY_MONTHS,
  validateReportFile,
} from "./logic";
import { currentMoment, monthName, MyBoundary } from "./shared";

const DEADLINE = "23:59";
const NOTE_MAX = 300;

const statusBadge: Record<MyReportStatus, { tone: BadgeTone; label: "adminC.submitted" | "adminC.late" | "adminC.missing" | "status.attendance.leave" }> = {
  submitted: { tone: "success", label: "adminC.submitted" },
  late: { tone: "warning", label: "adminC.late" },
  missing: { tone: "danger", label: "adminC.missing" },
  leave: { tone: "violet", label: "status.attendance.leave" },
};

export function MyReportScreen() {
  return <MyBoundary>{(data) => <Report data={data} />}</MyBoundary>;
}

function Report({ data }: { data: MyData }) {
  const now = currentMoment();
  const months = recentMonths(now.date, SALARY_HISTORY_MONTHS);
  const [month, setMonth] = React.useState(now.month);
  const [preview, setPreview] = React.useState<DailyReport | null>(null);
  const rows = pastReportRows(data.reports, data.attendance, month, now.date);
  const totals = reportTotals(rows);
  const fileName = (date: string) => reportFileName(data.employee.fullName, date);

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.daily")}
        title={t("me.report.title")}
        subtitle={t("me.report.intro", { time: formatTime(DEADLINE) })}
      />
      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <TodayReport data={data} />

        <GlassCard>
          <CardHeader
            className="items-center"
            title={t("me.report.past")}
            subtitle={t("me.report.pastSummary", {
              month: monthName(month),
              submitted: totals.submitted,
              total: totals.required,
            })}
            action={
              <Select
                className="w-36"
                aria-label={t("adminC.month")}
                value={month}
                onChange={setMonth}
                options={[...months].reverse().map((value) => ({ value, label: monthName(value) }))}
              />
            }
          />
          {rows.length === 0 && <p className="type-label py-8 text-center">{t("me.report.noPast")}</p>}
          <ul>
            {rows.map((row) => (
              <PastRow key={row.date} row={row} onPreview={setPreview} />
            ))}
          </ul>
        </GlassCard>
      </div>

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        {preview && (
          <DialogContent
            eyebrow={t("adminC.dailyWorkReport")}
            title={fileName(preview.date)}
            description={`${formatShortDate(preview.date)} · ${preview.sizeMb} MB`}
          >
            <div className="well flex flex-col gap-2 p-4 text-sm text-body">
              {preview.pages[0]?.map((line, index) => (
                <p key={index} className={cn(index % 2 === 0 && "font-semibold text-white")}>
                  {line}
                </p>
              ))}
            </div>
            <p className="type-label mt-4 text-xs">{t("adminC.aiSummary")}</p>
            <p className="mt-1 text-sm text-body">{preview.summary}</p>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function PastRow({ row, onPreview }: { row: MyReportRow; onPreview: (report: DailyReport) => void }) {
  const badge = statusBadge[row.status];
  const report = row.report;
  const hasFile = Boolean(report?.submittedAt);

  let detail = t("me.report.missingDetail", { time: formatTime(DEADLINE) });
  if (row.status === "leave") detail = t("me.report.leaveDetail");
  if (report?.submittedAt) {
    const time = formatTime(report.submittedAt.slice(11, 16));
    const size = `${report.sizeMb} MB`;
    detail =
      row.status === "late"
        ? t("me.report.lateDetail", { date: formatDayMonth(report.submittedAt.slice(0, 10)), time, size })
        : t("me.report.submittedDetail", { time, size });
  }

  return (
    <li className="flex items-center gap-3 border-b border-line-soft py-3.5 last:border-b-0">
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-button border border-danger/40 bg-danger/15 text-[10px] font-bold text-danger-text"
      >
        {hasFile ? "PDF" : <Minus className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-white">{formatShortDate(row.date)}</p>
        <p className="type-label truncate text-xs">{detail}</p>
      </div>
      <Badge tone={badge.tone}>{t(badge.label)}</Badge>
      {hasFile && report && (
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label={t("me.report.view", { date: formatShortDate(row.date) })}
          onClick={() => onPreview(report)}
        >
          <Eye />
        </Button>
      )}
    </li>
  );
}

/**
 * The chosen file with a fake upload that counts up to 100%.
 * Mock only: nothing is sent anywhere. Mounted once per file (`key`), so each file starts at 0.
 */
function UploadingFile({
  name,
  sizeMb,
  onReady,
  onRemove,
}: {
  name: string;
  sizeMb: number;
  onReady: () => void;
  onRemove: () => void;
}) {
  const [progress, setProgress] = React.useState(0);
  const done = progress >= 100;

  React.useEffect(() => {
    if (done) {
      onReady();
      return;
    }
    const timer = window.setTimeout(() => setProgress((current) => Math.min(100, current + 9)), 110);
    return () => window.clearTimeout(timer);
  }, [progress, done, onReady]);

  return (
    <FileRow name={name} detail={`${sizeMb} MB · ${progress}%`} progress={progress} onRemove={onRemove} />
  );
}

function TodayReport({ data }: { data: MyData }) {
  const now = currentMoment();
  const toast = useToast();
  const command = useMyCommand();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [note, setNote] = React.useState("");
  const [dragging, setDragging] = React.useState(false);
  const [uploaded, setUploaded] = React.useState(false);
  const markUploaded = React.useCallback(() => setUploaded(true), []);

  const report = data.reports.find((item) => item.date === now.date);
  const submitted = Boolean(report?.submittedAt);
  const attendance = data.attendance.find((item) => item.date === now.date);
  const notRequired = attendance?.status === "leave" || attendance?.status === "weekly_off";
  const minutesLeft = Math.max(0, toMinutes(DEADLINE) - toMinutes(now.time));
  const name = reportFileName(data.employee.fullName, now.date);

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    const error = validateReportFile(chosen);
    setFileError(error ? t(`me.report.error.${error}`) : null);
    setFile(error ? null : chosen);
    setUploaded(false);
  }

  function submit() {
    if (!file) return;
    command.mutate(
      {
        kind: "submitReport",
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        note,
      },
      {
        onSuccess: () => {
          setFile(null);
          setNote("");
          toast({ title: t("me.report.sent"), description: t("me.report.sentBody"), tone: "success" });
        },
      },
    );
  }

  return (
    <GlassCard surface="tint" className="lg:p-8">
      <CardHeader
        title={<span className="text-lg">{t("me.report.today", { date: formatShortDate(now.date) })}</span>}
        subtitle={
          submitted && report?.submittedAt
            ? t("me.report.submittedDetail", {
                time: formatTime(report.submittedAt.slice(11, 16)),
                size: `${report.sizeMb} MB`,
              })
            : t("me.report.dueBy", { time: formatTime(DEADLINE), left: formatDuration(minutesLeft) })
        }
        action={
          <Badge tone={submitted ? "success" : "neutral"}>
            {t(submitted ? "adminC.submitted" : "me.report.notSubmitted")}
          </Badge>
        }
      />

      {submitted && report ? (
        <>
          <FileRow name={name} detail={`${report.sizeMb} MB · 100%`} progress={100} />
          <p className="type-label mt-4 text-xs">{t("me.report.note")}</p>
          <p className="mt-1 text-sm text-body">{report.summary}</p>
        </>
      ) : notRequired ? (
        <p className="type-body py-6 text-center">{t("me.report.notRequired")}</p>
      ) : (
        <>
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              choose(event.dataTransfer.files[0]);
            }}
            className={cn(
              "flex flex-col items-center rounded-card border border-dashed border-sky/40 bg-sky/[0.06] px-4 py-8 text-center transition-colors",
              dragging && "border-sky bg-sky/15",
            )}
          >
            <span className="flex size-14 items-center justify-center rounded-card border border-sky/40 bg-sky/15 text-sky-text">
              <Upload className="size-6" />
            </span>
            <p className="type-card mt-4">{t("me.report.drop")}</p>
            <p className="type-body mt-2">
              {t("me.report.or")}{" "}
              <button
                type="button"
                className="font-semibold text-sky-text hover:text-white"
                onClick={() => inputRef.current?.click()}
              >
                {t("me.report.browse")}
              </button>{" "}
              · {t("me.report.limits")}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-label={t("me.report.chooseFile")}
              onChange={(event) => {
                choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>

          {fileError && (
            <p role="alert" className="mt-3 text-sm text-danger-text">
              {fileError}
            </p>
          )}

          {file && (
            <UploadingFile
              key={`${file.name}-${file.size}-${file.lastModified}`}
              name={name}
              sizeMb={bytesToMb(file.size)}
              onReady={markUploaded}
              onRemove={() => setFile(null)}
            />
          )}

          <Field className="mt-5" label={t("me.report.note")} htmlFor="report-note">
            <Input
              id="report-note"
              maxLength={NOTE_MAX}
              placeholder={t("me.report.notePlaceholder")}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>

          {command.error && (
            <p role="alert" className="mt-3 text-sm text-danger-text">
              {command.error.message}
            </p>
          )}

          <Button
            size="lg"
            className="mt-5 w-full"
            disabled={!file || !uploaded || command.isPending}
            onClick={submit}
          >
            <Check />
            {t("me.report.submit")}
          </Button>
        </>
      )}
    </GlassCard>
  );
}

function FileRow({
  name,
  detail,
  progress,
  onRemove,
}: {
  name: string;
  detail: string;
  progress: number;
  onRemove?: () => void;
}) {
  return (
    <div className="glass mt-4 flex items-center gap-3 p-3.5">
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-button border border-danger/40 bg-danger/15 text-[10px] font-bold text-danger-text"
      >
        PDF
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-3">
          <span className="truncate text-sm font-semibold text-white">{name}</span>
          <span className="type-label tabular shrink-0 text-xs">{detail}</span>
        </p>
        <ProgressBar className="mt-2" value={progress} label={t("me.report.uploadProgress")} />
      </div>
      {onRemove && (
        <Button variant="secondary" size="icon-sm" aria-label={t("me.report.remove")} onClick={onRemove}>
          <X />
        </Button>
      )}
    </div>
  );
}
