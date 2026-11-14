import { z } from "zod";
import type { PeriodDraftInput, PeriodReport } from "../phase8-types";
import { ApiError } from "../types";
import { nowInstant, todayDate } from "@/lib/clock";
import { t } from "@/lib/i18n";
import { expandDates, isScheduledDay } from "@/lib/logic/leave";
import {
  aggregateTime,
  periodFileName,
  periodRange,
  periodSources,
  sourceVersion,
  summarySections,
} from "@/lib/logic/period-reports";
import { contentHash } from "@/lib/logic/reports";
import { addNotice, readPhase8, writePhase8 } from "./phase8-store";
import { workWithHistory } from "./admin-c-store";
import { readPeople } from "./store";

type ErrorKey =
  "invalid" | "open" | "noSources" | "notFound" | "locked" | "reviewRequired" | "stale" | "incomplete";
const error = (key: ErrorKey, status = 422) =>
  new ApiError(t(`phase8.period.${key}`), status, status === 404 ? "not_found" : "validation");
const generateSchema = z.object({
  kind: z.enum(["weekly", "monthly"]),
  from: z.iso.date(),
  regenerate: z.boolean().optional(),
});
const sectionId = z.enum(["totals", "done", "upcoming", "meetings", "time", "highlights", "risks"]);
const draftSchema = z.object({
  editedSummary: z
    .array(
      z.object({
        id: sectionId,
        heading: z.string().trim().min(1).max(100),
        lines: z.array(z.string().max(2000)).max(200),
      }),
    )
    .length(7),
  reviewed: z.boolean(),
  acknowledgedIncomplete: z.boolean(),
});

export function generatePeriod(
  employeeId: string,
  input: { kind: "weekly" | "monthly"; from: string; regenerate?: boolean },
): PeriodReport {
  const parsed = generateSchema.safeParse(input);
  if (!parsed.success) throw error("invalid");
  const { kind, from: date, regenerate } = parsed.data;
  const { from, to } = periodRange(kind, date);
  if (to >= todayDate()) throw error("open");
  const data = readPhase8();
  const old = data.periodReports.find(
    (r) => r.employeeId === employeeId && r.kind === kind && r.from === from,
  );
  if (old?.status === "submitted" || (old && !regenerate)) return structuredClone(old);
  const sources = periodSources(data.dailyReports, employeeId, from, to);
  if (!sources.length) throw error("noSources");
  const people = readPeople();
  const employee = people.employees.find((e) => e.id === employeeId)!;
  const attendance = workWithHistory().attendance;
  const expected = expandDates(from, to).filter(
    (day) =>
      isScheduledDay(employee, day) &&
      !attendance.some(
        (r) =>
          r.employeeId === employeeId &&
          r.date === day &&
          (r.status === "leave" || r.status === "weekly_off"),
      ),
  );
  const coverage = {
    submitted: sources.length,
    expected: expected.length,
    missingDates: expected.filter((d) => !sources.some((r) => r.date === d)),
  };
  const totals = aggregateTime(sources);
  const generatedSummary = summarySections(sources, coverage, totals);
  const report: PeriodReport = {
    id: `${kind}:${from}:${employeeId}`,
    kind,
    employeeId,
    from,
    to,
    nameSnapshot: employee.fullName,
    usernameSnapshot: employee.username,
    roleSnapshot: people.roles.find((r) => r.id === employee.roleId)?.name ?? "",
    sourceReportIds: sources.map((r) => r.id),
    sourceVersion: sourceVersion(sources),
    coverage,
    totals,
    generatedSummary,
    editedSummary: structuredClone(generatedSummary),
    reviewed: false,
    acknowledgedIncomplete: false,
    status: "draft",
  };
  data.periodReports = [...data.periodReports.filter((r) => r.id !== report.id), report];
  addNotice(data, {
    id: `period-ready:${report.id}:${report.sourceVersion}`,
    to: employeeId,
    title: t("phase8.period.ready"),
    body: t("phase8.period.readyBody", { from, to }),
  });
  writePhase8(data);
  return structuredClone(report);
}

export function savePeriodDraft(employeeId: string, id: string, input: PeriodDraftInput): PeriodReport {
  const data = readPhase8();
  const report = data.periodReports.find((r) => r.id === id && r.employeeId === employeeId);
  if (!report) throw error("notFound", 404);
  if (report.status === "submitted") throw error("locked", 409);
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success || new Set(parsed.data.editedSummary.map((s) => s.id)).size !== 7)
    throw error("invalid");
  Object.assign(report, parsed.data);
  writePhase8(data);
  return structuredClone(report);
}

export function submitPeriod(employeeId: string, id: string): PeriodReport {
  const data = readPhase8();
  const report = data.periodReports.find((r) => r.id === id && r.employeeId === employeeId);
  if (!report) throw error("notFound", 404);
  if (report.status === "submitted") return structuredClone(report);
  if (!report.reviewed) throw error("reviewRequired");
  const sources = periodSources(data.dailyReports, employeeId, report.from, report.to);
  if (sourceVersion(sources) !== report.sourceVersion) throw error("stale", 409);
  if (report.coverage.missingDates.length && !report.acknowledgedIncomplete) throw error("incomplete");
  report.status = "submitted";
  report.submittedAt = nowInstant();
  report.pdf = {
    fileName: periodFileName(report),
    contentHash: contentHash(JSON.stringify(report.editedSummary)),
    generatorVersion: "jspdf-v1",
  };
  addNotice(data, {
    id: `period-submitted:${id}`,
    to: "admin",
    title: t("phase8.period.sent"),
    body: t("phase8.period.sentBody", { name: report.nameSnapshot, from: report.from, to: report.to }),
  });
  writePhase8(data);
  return structuredClone(report);
}
