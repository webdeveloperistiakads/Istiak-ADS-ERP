import type { DailyReportV2, PeriodReport, PeriodSection, ReportTimeSnapshot } from "@/lib/api/phase8-types";
import { addDays, formatDuration, parseDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { contentHash } from "./reports";
import { toMinutesRounded } from "./time";

export function periodRange(kind: "weekly" | "monthly", date: string) {
  if (kind === "monthly") {
    const from = `${date.slice(0, 7)}-01`;
    const next = new Date(`${from}T12:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
  }
  const day = parseDate(date).getDay();
  const from = addDays(date, -((day + 6) % 7));
  return { from, to: addDays(from, 6) };
}

export function periodSources(reports: DailyReportV2[], employeeId: string, from: string, to: string) {
  return reports
    .filter((r) => r.employeeId === employeeId && r.status === "submitted" && r.date >= from && r.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function sourceVersion(reports: DailyReportV2[]) {
  return contentHash(JSON.stringify(reports.map((r) => [r.id, r.sourceVersion, r.pdf?.contentHash])));
}

export function aggregateTime(reports: DailyReportV2[]): ReportTimeSnapshot {
  const unique = reports.filter((r, index) => reports.findIndex((other) => other.id === r.id) === index);
  const meetings = [...new Map(unique.flatMap((r) => r.time.meetings).map((m) => [m.id, m])).values()];
  const breaks = [...new Map(unique.flatMap((r) => r.time.breaks).map((b) => [b.id, b])).values()];
  const sum = (
    key: "grossSeconds" | "workingSeconds" | "breakSeconds" | "meetingSeconds" | "approvedOvertimeSeconds",
  ) => unique.reduce((total, r) => total + r.time[key], 0);
  return {
    meetings,
    breaks,
    grossSeconds: sum("grossSeconds"),
    workingSeconds: sum("workingSeconds"),
    breakSeconds: sum("breakSeconds"),
    meetingSeconds: sum("meetingSeconds"),
    approvedOvertimeSeconds: sum("approvedOvertimeSeconds"),
  };
}

export function summarySections(
  reports: DailyReportV2[],
  coverage: PeriodReport["coverage"],
  totals: ReportTimeSnapshot,
): PeriodSection[] {
  const uniqueText = (items: string[]) => [
    ...new Map(items.map((text) => [text.trim().toLowerCase().replace(/\s+/g, " "), text])).values(),
  ];
  const done = uniqueText(reports.flatMap((r) => r.done.map((item) => item.text)));
  const upcoming = uniqueText(reports.flatMap((r) => r.upcoming.map((item) => item.text)));
  const duration = (seconds: number) => formatDuration(toMinutesRounded(seconds));
  return [
    {
      id: "totals",
      heading: t("phase8.period.totals"),
      lines: [
        t("phase8.period.coverage", {
          submitted: coverage.submitted,
          expected: coverage.expected,
        }),
      ],
    },
    { id: "done", heading: t("phase8.reports.done"), lines: done },
    { id: "upcoming", heading: t("phase8.reports.upcoming"), lines: upcoming },
    {
      id: "meetings",
      heading: t("phase8.reports.meetings"),
      lines: totals.meetings.map((m) => `${m.date}: ${m.title}`),
    },
    {
      id: "time",
      heading: t("phase8.reports.time"),
      lines: [
        t("phase8.period.workTotal", { time: duration(totals.workingSeconds) }),
        t("phase8.period.breakTotal", { time: duration(totals.breakSeconds) }),
        t("phase8.period.overtimeTotal", { time: duration(totals.approvedOvertimeSeconds) }),
      ],
    },
    {
      id: "highlights",
      heading: t("phase8.period.highlights"),
      lines: [t("phase8.period.highlight", { count: done.length })],
    },
    {
      id: "risks",
      heading: t("phase8.period.risks"),
      lines: [
        coverage.missingDates.length
          ? t("phase8.period.missing", { dates: coverage.missingDates.join(", ") })
          : t("phase8.period.noMissing"),
        ...reports.filter((r) => r.dayNote).map((r) => `${r.date}: ${r.dayNote}`),
      ],
    },
  ];
}

export function periodFileName(report: Pick<PeriodReport, "kind" | "usernameSnapshot" | "from">) {
  const kind = report.kind === "weekly" ? "WeeklyReport" : "MonthlyReport";
  return `IstiakAds_${kind}_${report.usernameSnapshot}_${report.from}.pdf`;
}
