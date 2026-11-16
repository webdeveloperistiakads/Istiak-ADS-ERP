import { z } from "zod";
import { addDays } from "@/lib/format";
import { todayDate, liveInstant } from "@/lib/clock";
import { t } from "@/lib/i18n";
import { toMinutes } from "@/lib/payroll";
import { effectiveAttendance, isScheduledDay } from "@/lib/logic/leave";
import { periodRange } from "@/lib/logic/period-reports";
import { competitionRanks, reportItemCounts, scorePeriod } from "@/lib/logic/productivity";
import { buildTimeSnapshot, dhakaInstant } from "@/lib/logic/time";
import { overtimeMinutes } from "@/lib/logic/work";
import type { ProductivityInputs, ProductivityPeriod, ProductivityRank } from "../phase8-types";
import { ApiError } from "../types";
import { readPhase8 } from "./phase8-store";
import { readPeople } from "./store";
import { readWork } from "./work-store";

export function validateProductivityQuery(query: { period: ProductivityPeriod }) {
  if (!z.object({ period: z.enum(["weekly", "monthly", "all"]) }).safeParse(query).success) {
    throw new ApiError(t("work.invalid"), 422, "validation");
  }
}

export function productivityRange(period: ProductivityPeriod) {
  const today = todayDate();
  if (period !== "all") return { from: periodRange(period, today).from, to: addDays(today, -1) };
  const data = readPhase8();
  const dates = [...readWork().attendance.map((r) => r.date), ...data.dailyReports.map((r) => r.date)].sort();
  return { from: dates[0] ?? today, to: addDays(today, -1) };
}

function sourceData() {
  const employees = readPeople().employees;
  const data = readPhase8();
  const work = readWork();
  const attendance = effectiveAttendance(work.attendance, data.leave, employees);
  return { employees, data, work, attendance };
}

export function productivityDetails(
  employeeId: string,
  query: { period: ProductivityPeriod },
  override?: { from: string; to: string },
  context = sourceData(),
) {
  validateProductivityQuery(query);
  const { employees, data, work } = context;
  const employee = employees.find((e) => e.id === employeeId);
  if (!employee) throw new ApiError(t("phase8.productivity.notFound"), 404, "not_found");
  const attendance = new Map(
    context.attendance.filter((r) => r.employeeId === employeeId).map((r) => [r.date, r]),
  );
  const reports = new Map(
    data.dailyReports
      .filter((r) => r.employeeId === employeeId && r.status === "submitted")
      .map((r) => [r.date, r]),
  );
  const range = override ?? productivityRange(query.period);
  const inputs: ProductivityInputs[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    if (!isScheduledDay(employee, date)) continue;
    const record = attendance.get(date);
    if (record?.status === "leave" || record?.status === "weekly_off") continue;
    const report = reports.get(date);
    const time =
      report?.time ??
      buildTimeSnapshot({
        date,
        record,
        meetings: data.meetings.filter((m) => m.employeeId === employeeId),
        breaks: data.breaks.filter((b) => b.employeeId === employeeId),
        now: liveInstant(),
        approvedOvertimeMinutes: work.overtime
          .filter((o) => o.employeeId === employeeId && o.date === date && o.status === "approved")
          .reduce((sum, o) => sum + overtimeMinutes(o), 0),
        approvedOvertimeWindows: work.overtime
          .filter((o) => o.employeeId === employeeId && o.date === date && o.status === "approved")
          .map((o) => [
            Date.parse(dhakaInstant(date, o.officeEnd)),
            Date.parse(dhakaInstant(date, o.checkOut)),
          ]),
      });
    const scheduledSeconds =
      report?.productivitySnapshot?.scheduledSeconds ??
      (employee.workingHours !== undefined
        ? employee.workingHours * 3600
        : Math.max(0, toMinutes(employee.officeEnd) - toMinutes(employee.officeStart)) * 60);
    inputs.push({
      date,
      scheduledSeconds,
      ...time,
      ...(report?.productivitySnapshot ?? reportItemCounts(report, work.tasks)),
      reportSubmitted: Boolean(report),
    });
  }
  // Explicit projection: source meetings/breaks/text never enter the score DTO.
  return scorePeriod(
    employeeId,
    range,
    inputs.map((i) => ({
      date: i.date,
      scheduledSeconds: i.scheduledSeconds,
      workingSeconds: i.workingSeconds,
      breakSeconds: i.breakSeconds,
      meetingSeconds: i.meetingSeconds,
      approvedOvertimeSeconds: i.approvedOvertimeSeconds,
      doneCount: i.doneCount,
      upcomingCount: i.upcomingCount,
      reportSubmitted: i.reportSubmitted,
    })),
  );
}

export function productivityLeaderboard(query: { period: ProductivityPeriod }): ProductivityRank[] {
  validateProductivityQuery(query);
  const range = productivityRange(query.period);
  const previousRange =
    query.period === "all" ? undefined : periodRange(query.period, addDays(range.from, -1));
  const context = sourceData();
  const people = context.employees;
  const rows = (previous: boolean) =>
    competitionRanks(
      people.map((e) => {
        const result = productivityDetails(e.id, query, previous ? previousRange : range, context);
        return {
          employee: {
            id: e.id,
            fullName: e.fullName,
            departmentId: e.departmentId,
            avatarTone: e.avatarTone,
          },
          score: result.score,
          coverage: result.coverage,
        };
      }),
    );
  const current = rows(false);
  const previous = previousRange ? rows(true) : [];
  return current.map((row) => ({
    ...row,
    previousRank: previous.find((r) => r.employee.id === row.employee.id)?.rank ?? undefined,
  }));
}
