"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { QueryState } from "./query-state";
import { Badge, type BadgeTone } from "@/components/surface/badge";
import { useToast } from "@/components/surface/toast";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { DailyReportV2, EmployeeReport, ReportTimeSnapshot } from "@/lib/api/phase8-types";
import { nowInstant } from "@/lib/clock";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { DailyReportStatus } from "@/lib/logic/reports";
import { dhakaTime, toMinutesRounded } from "@/lib/logic/time";
import { reportPdf, formatInstant, type PdfContent } from "@/lib/reports/pdf-content";
import { downloadPdf } from "@/lib/reports/pdf-render";

const statusTones: Record<DailyReportStatus, BadgeTone> = {
  submitted: "success",
  late: "warning",
  missing: "danger",
};

export function ReportStatusBadge({ status }: { status: DailyReportStatus }) {
  return <Badge tone={statusTones[status]}>{t(`phase8.reports.status.${status}`)}</Badge>;
}

/** A neat numbered list; shows the "nothing here" line when it is empty. */
export function NumberedList({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="type-label">{empty}</p>;
  return (
    <ol className="flex flex-col gap-2">
      {items.map((text, index) => (
        <li key={`${index}-${text}`} className="flex gap-3 text-sm text-body">
          <span className="tabular flex size-6 shrink-0 items-center justify-center rounded-full bg-sky/15 text-xs font-bold text-sky-text">
            {index + 1}
          </span>
          <span className="min-w-0 whitespace-pre-wrap break-words pt-0.5">{text}</span>
        </li>
      ))}
    </ol>
  );
}

/** Meetings, break time, working time and approved overtime of a report. */
export function ReportTime({ time }: { time: ReportTimeSnapshot }) {
  const meetings = time.meetings.map(
    (meeting) =>
      `${formatTime(dhakaTime(meeting.startAt))} – ${formatTime(dhakaTime(meeting.endAt))} · ${meeting.title}`,
  );
  const stats: [string, number][] = [
    [t("phase8.lunch.breakToday"), time.breakSeconds],
    [t("phase8.lunch.workingTime"), time.workingSeconds],
    [t("phase8.reports.overtime"), time.approvedOvertimeSeconds],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="type-label mb-2">{t("phase8.reports.meetings")}</h3>
        <NumberedList items={meetings} empty={t("phase8.reports.noMeetings")} />
      </div>
      <dl className="grid grid-cols-3 gap-3">
        {stats.map(([label, seconds]) => (
          <div key={label} className="rounded-button border border-line-soft px-3 py-2">
            <dt className="type-label text-xs">{label}</dt>
            <dd className="tabular text-base font-bold text-white">
              {formatDuration(toMinutesRounded(seconds))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The whole daily report, read-only: used for locked reports and the admin view. */
export function DailyReportView({ report }: { report: DailyReportV2 }) {
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          [t("phase8.reports.employee"), report.nameSnapshot],
          [t("phase8.reports.role"), report.roleSnapshot],
          [t("phase8.reports.date"), formatDate(report.date)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="type-label text-xs">{label}</dt>
            <dd className="text-sm font-semibold text-white">{value}</dd>
          </div>
        ))}
      </dl>
      {report.submittedAt && (
        <p className="type-label">
          {t("phase8.reports.locked", { time: formatInstant(report.submittedAt) })}
        </p>
      )}
      <section>
        <h3 className="type-card mb-2">{t("phase8.reports.done")}</h3>
        <NumberedList items={report.done.map((item) => item.text)} empty={t("phase8.reports.noDone")} />
      </section>
      <section>
        <h3 className="type-card mb-2">{t("phase8.reports.upcoming")}</h3>
        <NumberedList
          items={report.upcoming.map((item) => item.text)}
          empty={t("phase8.reports.noUpcoming")}
        />
      </section>
      <ReportTime time={report.time} />
      <section>
        <h3 className="type-card mb-2">{t("phase8.reports.note")}</h3>
        <p className="type-body whitespace-pre-wrap">{report.dayNote || t("phase8.reports.noNote")}</p>
      </section>
    </div>
  );
}

/** Starts a PDF download; jsPDF is loaded only when this runs (on click). */
export function usePdfDownload() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function download(content: PdfContent) {
    setBusy(true);
    try {
      await downloadPdf(content);
    } catch {
      toast({ title: t("phase8.reports.downloadFailed"), tone: "danger" });
    } finally {
      setBusy(false);
    }
  }
  return { busy, download };
}

/** One-click PDF download of a daily report. */
export function DailyPdfButton({
  report,
  ...props
}: { report: EmployeeReport } & Omit<ButtonProps, "onClick">) {
  const pdf = usePdfDownload();
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={pdf.busy}
      {...props}
      onClick={() => void pdf.download(reportPdf(report, nowInstant()))}
    >
      <Download />
      {t("phase8.reports.download")}
    </Button>
  );
}

export function ReportView({ report }: { report: EmployeeReport }) {
  if (report.kind === "daily") return <DailyReportView report={report} />;
  return (
    <div className="flex flex-col gap-5">
      <p className="type-label">
        {t("phase8.period.coverage", {
          submitted: report.coverage.submitted,
          expected: report.coverage.expected,
        })}
      </p>
      {report.editedSummary.map((section) => (
        <section key={section.id}>
          <h3 className="type-card mb-2">{section.heading}</h3>
          <NumberedList items={section.lines} empty={t("phase8.period.empty")} />
        </section>
      ))}
    </div>
  );
}

/** Direct links are authorized through the same get endpoint as every other read. */
export function ReportLinkDialog() {
  const id = useSearchParams().get("id");
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  const query = useQuery({
    queryKey: ["reports", "detail", session.data?.username, id],
    queryFn: () => api.reports.get(id!),
    enabled: Boolean(id),
  });
  return (
    <Dialog open={Boolean(id)} onOpenChange={(open) => !open && router.replace(pathname)}>
      <DialogContent className="max-w-[700px]" title={query.data?.nameSnapshot ?? t("phase8.reports.view")}>
        {query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : query.data ? (
          <>
            <ReportView report={query.data} />
            <div className="mt-4">
              <DailyPdfButton report={query.data} />
            </div>
          </>
        ) : (
          <QueryState />
        )}
      </DialogContent>
    </Dialog>
  );
}
