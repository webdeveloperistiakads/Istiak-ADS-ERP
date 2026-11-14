import type { KpiCandidate } from "@/lib/api/phase8-types";
import type { MockEvent, WorkData } from "@/lib/api/work-types";
import type { Employee, PointEntry } from "@/types";
import { ruleMatches } from "./work";
import { MOCK_TODAY } from "@/lib/clock";
import { minutesAfterStart, toMinutes } from "@/lib/payroll";

export function legacyCandidate(point: PointEntry): KpiCandidate {
  const ruleName = point.source.kind === "rule" ? point.source.ruleName : "";
  return {
    id: `legacy:${point.id}`,
    employeeId: point.employeeId,
    eventId: `legacy:${point.id}`,
    ruleId: `legacy:${ruleName}`,
    ruleName,
    ruleVersion: "legacy",
    eventDate: point.date,
    proposedPoints: point.points,
    reason: point.reason,
    status: "approved",
    createdAt: `${point.date}T04:00:00.000Z`,
    decidedAt: `${point.date}T04:00:00.000Z`,
    decidedBy: "legacy-migration",
    appliedEntryId: point.id,
  };
}

/** Snapshot each source event once, including unmatched events; rule edits
 * cannot re-evaluate a historical event or resurrect a rejected award. */
export function queueAutomaticEvent(data: WorkData, event: MockEvent, employees: Employee[]) {
  data.kpiCandidates ??= [];
  data.processedAutoEventIds ??= [];
  if (data.processedAutoEventIds.includes(event.id)) return;
  data.processedAutoEventIds.push(event.id);
  for (const rule of data.rules) {
    if (!ruleMatches(rule, event, employees)) continue;
    const used = data.kpiCandidates
      .filter(
        (candidate) =>
          candidate.ruleId === rule.id &&
          candidate.employeeId === event.employeeId &&
          candidate.eventDate === event.date,
      )
      .reduce((sum, candidate) => sum + Math.abs(candidate.proposedPoints), 0);
    const units =
      rule.condition === "approved_hours" || rule.condition === "overdue_days" ? Math.floor(event.value) : 1;
    const magnitude = Math.max(0, Math.min(rule.maxPerDay - used, units * rule.points));
    if (!magnitude) continue;
    const version = String(rule.version ?? 1);
    data.kpiCandidates.push({
      id: `candidate:${event.id}:${rule.id}:${version}`,
      employeeId: event.employeeId,
      eventId: event.id,
      ruleId: rule.id,
      ruleVersion: version,
      ruleName: rule.name,
      eventDate: event.date,
      proposedPoints: magnitude * (rule.direction === "reward" ? 1 : -1),
      reason: rule.name,
      status: "pending",
      createdAt: `${event.date}T05:30:00.000Z`,
    });
  }
}

/** Source events for mock scanner/scheduled evaluation. Off/PL dates cannot
 * generate attendance or report-missing deductions. */
export function operationalEvents(
  data: WorkData,
  employees: Employee[],
  reports: { employeeId: string; date: string; submittedAt?: string }[],
): MockEvent[] {
  const result: MockEvent[] = [];
  for (const record of data.attendance) {
    const employee = employees.find((item) => item.id === record.employeeId);
    if (
      !employee ||
      record.date > MOCK_TODAY ||
      record.status === "leave" ||
      record.status === "weekly_off" ||
      (employee.joiningDate && record.date < employee.joiningDate)
    )
      continue;
    if (record.checkIn)
      result.push({
        id: `attendance-in:${record.employeeId}:${record.date}`,
        employeeId: record.employeeId,
        date: record.date,
        event: "check_in",
        condition: "late_minutes",
        value: minutesAfterStart(record.checkIn, employee.officeStart),
      });
    if (record.checkOut)
      result.push({
        id: `attendance-out:${record.employeeId}:${record.date}`,
        employeeId: record.employeeId,
        date: record.date,
        event: "check_out",
        condition: "early_minutes",
        value: toMinutes(employee.officeEnd) - toMinutes(record.checkOut),
      });
    if (
      record.date < MOCK_TODAY &&
      !reports.some(
        (report) =>
          report.employeeId === record.employeeId && report.date === record.date && report.submittedAt,
      )
    )
      result.push({
        id: `report-missing:${record.employeeId}:${record.date}`,
        employeeId: record.employeeId,
        date: record.date,
        event: "report_missing",
        condition: "report_missing",
        value: 1,
      });
  }
  for (const task of data.tasks) {
    const due = task.originalDue ?? task.due;
    if (task.status === "done" || due >= MOCK_TODAY) continue;
    result.push({
      id: `task-overdue:${task.id}:${due}`,
      employeeId: task.employeeId,
      date: MOCK_TODAY,
      event: "task_overdue",
      condition: "overdue_days",
      value: Math.floor((Date.parse(`${MOCK_TODAY}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86400000),
    });
  }
  return result;
}
