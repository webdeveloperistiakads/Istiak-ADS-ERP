import type { LeaveRequest } from "@/lib/api/phase8-types";
import { addDays, parseDate } from "@/lib/format";
import { isLate } from "@/lib/payroll";
import type { AttendanceRecord, DateString, Employee, MonthString, SalaryPolicy, Weekday } from "@/types";

const weekdays: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MAX_RANGE_DAYS = 366;

export function weekdayOf(date: DateString): Weekday {
  return weekdays[parseDate(date).getDay()];
}

/** Every date from `from` to `to`, both included. Empty when `to` is earlier. */
export function expandDates(from: DateString, to: DateString): DateString[] {
  const dates: DateString[] = [];
  for (let date = from; date <= to && dates.length < MAX_RANGE_DAYS; date = addDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

type Schedule = Pick<Employee, "weeklyOff" | "joiningDate">;

/** A day the employee is expected in: not a weekly off, not before joining. */
export function isScheduledDay(employee: Schedule, date: DateString): boolean {
  if (employee.joiningDate && date < employee.joiningDate) return false;
  return !employee.weeklyOff.includes(weekdayOf(date));
}

/** The days a leave request really covers. Weekly off days stay Off. */
export function leaveDates(request: Pick<LeaveRequest, "from" | "to">, employee: Schedule): DateString[] {
  return expandDates(request.from, request.to).filter((date) => isScheduledDay(employee, date));
}

export type LeaveConflict = "range" | "noWorkdays" | "overlap" | "punches" | "finalized";

interface LeaveCheck {
  input: Pick<LeaveRequest, "from" | "to">;
  employee: Schedule & Pick<Employee, "id">;
  /** Every request of this employee. */
  requests: LeaveRequest[];
  /** Raw scanner records, before any leave is applied. */
  attendance: AttendanceRecord[];
  finalizedMonths: MonthString[];
}

/** Why a leave range cannot be requested, or null when it can. */
export function leaveConflict(check: LeaveCheck): LeaveConflict | null {
  const { input, employee } = check;
  if (input.to < input.from || expandDates(input.from, input.to).length >= MAX_RANGE_DAYS) return "range";
  const dates = leaveDates(input, employee);
  if (!dates.length) return "noWorkdays";
  if (dates.some((date) => check.finalizedMonths.includes(date.slice(0, 7)))) return "finalized";

  // A rejected range may be applied for again; pending and approved ones block it.
  const taken = check.requests.some(
    (request) =>
      request.employeeId === employee.id &&
      request.status !== "rejected" &&
      request.from <= input.to &&
      request.to >= input.from,
  );
  if (taken) return "overlap";

  const punched = check.attendance.some(
    (record) => record.employeeId === employee.id && dates.includes(record.date) && Boolean(record.checkIn),
  );
  return punched ? "punches" : null;
}

/**
 * Attendance as every screen and calculation should see it: approved Paid
 * Leave marks its scheduled days as leave. Raw punches are kept, nothing is
 * invented, and pending or rejected requests change nothing.
 */
export function effectiveAttendance(
  records: AttendanceRecord[],
  requests: LeaveRequest[],
  employees: (Schedule & Pick<Employee, "id">)[],
): AttendanceRecord[] {
  const result = records.map((record) => ({ ...record }));
  const byKey = new Map(result.map((record) => [`${record.employeeId}:${record.date}`, record]));

  for (const request of requests) {
    if (request.status !== "approved") continue;
    const employee = employees.find((item) => item.id === request.employeeId);
    if (!employee) continue;
    for (const date of leaveDates(request, employee)) {
      const existing = byKey.get(`${employee.id}:${date}`);
      if (existing) {
        existing.status = "leave";
        existing.leaveRequestId = request.id;
        continue;
      }
      const added: AttendanceRecord = {
        employeeId: employee.id,
        date,
        status: "leave",
        leaveRequestId: request.id,
      };
      byKey.set(`${employee.id}:${date}`, added);
      result.push(added);
    }
  }
  return result;
}

/** Approved requests that touch a month. */
export function approvedLeaveInMonth(requests: LeaveRequest[], month: MonthString): LeaveRequest[] {
  return requests.filter(
    (request) =>
      request.status === "approved" && request.from.slice(0, 7) <= month && request.to.slice(0, 7) >= month,
  );
}

/** Paid leave days of one employee in a month (scheduled days only). */
export function paidLeaveDays(records: AttendanceRecord[], employeeId: string, month: MonthString): number {
  return records.filter(
    (record) =>
      record.employeeId === employeeId && record.date.startsWith(month) && record.status === "leave",
  ).length;
}

/** `pre` = before joining, `future` = not happened yet, `none` = no record for a past workday. */
export type CalendarCellKind = "present" | "late" | "absent" | "leave" | "off" | "pre" | "future" | "none";

/** One cell of a calendar. Order of precedence: pre-joining, Off, PL, then the scanner record. */
export function calendarCell(
  record: AttendanceRecord | undefined,
  date: DateString,
  employee: Schedule & Pick<Employee, "officeStart">,
  policy: Pick<SalaryPolicy, "graceMinutes">,
  today: DateString,
): CalendarCellKind {
  if (employee.joiningDate && date < employee.joiningDate) return "pre";
  if (record?.status === "weekly_off" || employee.weeklyOff.includes(weekdayOf(date))) return "off";
  if (record?.status === "leave") return "leave";
  if (date > today) return "future";
  if (!record) return "none";
  if (!record.checkIn) return date === today ? "none" : "absent";
  return isLate(record.checkIn, employee.officeStart, policy.graceMinutes) ? "late" : "present";
}

/** Days of a month as `YYYY-MM-DD`, in order. Handles leap years. */
export function monthDates(month: MonthString): DateString[] {
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(year, monthNumber, 0).getDate();
  return Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}
