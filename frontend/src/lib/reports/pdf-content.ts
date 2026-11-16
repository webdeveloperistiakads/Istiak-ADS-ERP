import type { DailyReportV2, EmployeeReport, ISOInstant, PeriodReport } from "@/lib/api/phase8-types";
import { periodFileName } from "@/lib/logic/period-reports";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { dailyPdfFileName } from "@/lib/logic/reports";
import { dhakaDate, dhakaTime, toMinutesRounded } from "@/lib/logic/time";

/**
 * What a report PDF says, as plain data. `pdf-render.ts` draws exactly this
 * with jsPDF, so tests check this content instead of the binary file.
 */
export interface PdfSection {
  heading: string;
  /** "numbered" draws "1. …", "plain" draws one line per entry. */
  kind: "numbered" | "plain";
  lines: string[];
  /** Shown when there are no lines. */
  empty: string;
}

export interface PdfContent {
  fileName: string;
  company: string;
  title: string;
  /** Label and value pairs under the title. */
  meta: [label: string, value: string][];
  sections: PdfSection[];
  /** Left side of every page's footer; the page number is added on the right. */
  footer: string;
}

const replacements: Record<string, string> = {
  "–": "-",
  "—": "-",
  "−": "-",
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "…": "...",
  "→": "->",
  "•": "-",
};

/**
 * jsPDF's built-in fonts cover Latin-1 only. Common typographic characters
 * become plain ones; other scripts are preserved for the renderer's canvas fallback.
 */
export function pdfSafe(text: string): string {
  return [...text].map((char) => replacements[char] ?? char).join("");
}

function duration(seconds: number): string {
  return formatDuration(toMinutesRounded(seconds));
}

/** "Tue, 10 Nov 2026, 11:30 AM" in Dhaka time. */
export function formatInstant(instant: ISOInstant): string {
  return `${formatDate(dhakaDate(instant))}, ${formatTime(dhakaTime(instant))}`;
}

export function dailyReportPdf(report: DailyReportV2, generatedAt: ISOInstant): PdfContent {
  const meetings = report.time.meetings.map((meeting) => {
    const range = `${formatTime(dhakaTime(meeting.startAt))} - ${formatTime(dhakaTime(meeting.endAt))}`;
    return `${range}  ${meeting.title}`;
  });
  const status =
    report.status === "submitted" && report.submittedAt
      ? t("phase8.reports.pdf.submittedAt", { time: formatInstant(report.submittedAt) })
      : t("phase8.reports.draft");
  const content: PdfContent = {
    fileName: dailyPdfFileName(report.usernameSnapshot, report.date),
    company: t("phase8.reports.pdf.company"),
    title: t("phase8.reports.pdf.dailyTitle"),
    meta: [
      [t("phase8.reports.employee"), report.nameSnapshot],
      [t("phase8.reports.role"), report.roleSnapshot],
      [t("phase8.reports.date"), formatDate(report.date)],
      [t("common.status"), status],
    ],
    sections: [
      {
        heading: t("phase8.reports.done"),
        kind: "numbered",
        lines: report.done.map((item) => item.text),
        empty: t("phase8.reports.noDone"),
      },
      {
        heading: t("phase8.reports.upcoming"),
        kind: "numbered",
        lines: report.upcoming.map((item) => item.text),
        empty: t("phase8.reports.noUpcoming"),
      },
      {
        heading: t("phase8.reports.meetings"),
        kind: "numbered",
        lines: meetings,
        empty: t("phase8.reports.noMeetings"),
      },
      {
        heading: t("phase8.reports.time"),
        kind: "plain",
        empty: "",
        lines: [
          `${t("phase8.lunch.breakToday")}: ${duration(report.time.breakSeconds)}`,
          `${t("phase8.lunch.workingTime")}: ${duration(report.time.workingSeconds)}`,
          `${t("phase8.reports.overtime")}: ${duration(report.time.approvedOvertimeSeconds)}`,
        ],
      },
      {
        heading: t("phase8.reports.note"),
        kind: "plain",
        lines: report.dayNote ? [report.dayNote] : [],
        empty: t("phase8.reports.noNote"),
      },
    ],
    footer: t("phase8.reports.pdf.generated", { time: formatInstant(generatedAt) }),
  };
  return sanitize(content);
}

/** Applies `pdfSafe` to every piece of text the PDF prints. */
export function sanitize(content: PdfContent): PdfContent {
  return {
    ...content,
    company: pdfSafe(content.company),
    title: pdfSafe(content.title),
    meta: content.meta.map(([label, value]) => [pdfSafe(label), pdfSafe(value)]),
    sections: content.sections.map((section) => ({
      ...section,
      heading: pdfSafe(section.heading),
      lines: section.lines.map(pdfSafe),
      empty: pdfSafe(section.empty),
    })),
    footer: pdfSafe(content.footer),
  };
}

export function periodReportPdf(report: PeriodReport, generatedAt: ISOInstant): PdfContent {
  return sanitize({
    fileName: periodFileName(report),
    company: t("phase8.reports.pdf.company"),
    title: t(`phase8.period.${report.kind}Title`),
    meta: [
      [t("phase8.reports.employee"), report.nameSnapshot],
      [t("phase8.reports.role"), report.roleSnapshot],
      [t("phase8.reports.date"), `${formatDate(report.from)} - ${formatDate(report.to)}`],
      [
        t("common.status"),
        report.submittedAt ? formatInstant(report.submittedAt) : t("phase8.reports.draft"),
      ],
    ],
    sections: report.editedSummary.map((s) => ({
      heading: s.heading,
      lines: s.lines,
      kind: "numbered",
      empty: t("phase8.period.empty"),
    })),
    footer: t("phase8.reports.pdf.generated", { time: formatInstant(generatedAt) }),
  });
}

export function reportPdf(report: EmployeeReport, generatedAt: ISOInstant) {
  return report.kind === "daily" ? dailyReportPdf(report, generatedAt) : periodReportPdf(report, generatedAt);
}
