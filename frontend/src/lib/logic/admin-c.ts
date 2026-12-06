import { calculateSalary, isLate, sumPoints, lateDeduction } from "@/lib/payroll";
import { MOCK_TODAY } from "@/lib/clock";
import type { AttendanceRecord, Employee, SalaryPolicy, UserRole } from "@/types";
import type {
  AdminData,
  ComplaintMessage,
  DailyReport,
  PayrollRow,
  SalaryChange,
  SalaryIncrement,
} from "@/lib/api/admin-c-types";
import type { WorkData } from "@/lib/api/work-types";
import { paidLeaveDays } from "./leave";
import { changesFor } from "./salary";

export function isMonthClosed(month: string, date = MOCK_TODAY) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month < date.slice(0, 7);
}

export function monthLabel(month: string) {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(month + "-01T00:00:00Z"));
}

export function baseForMonth(
  employee: Employee,
  month: string,
  increments: SalaryIncrement[],
  history: SalaryChange[] = [],
) {
  // Salary history wins: a month uses the latest change effective on or before it, so a change
  // from December never touches November. Older increments dated from that month on still add.
  const changes = changesFor(history, employee.id);
  const monthOf = (item: SalaryIncrement) => item.effectiveDate.slice(0, 7);
  const own = increments.filter((item) => item.employeeId === employee.id);
  const applicable = changes.filter((item) => item.effectiveMonth <= month).at(-1);
  if (applicable) {
    return (
      applicable.newAmount +
      own
        .filter((item) => monthOf(item) >= applicable.effectiveMonth && monthOf(item) <= month)
        .reduce((sum, item) => sum + item.amount, 0)
    );
  }
  if (changes.length) {
    // Before the first recorded change: the salary the first change replaced.
    return (
      changes[0].oldAmount -
      own
        .filter((item) => monthOf(item) > month && monthOf(item) < changes[0].effectiveMonth)
        .reduce((sum, item) => sum + item.amount, 0)
    );
  }
  // No history: the employee record is today's base. Reverse later increments for historical months.
  const later = increments.filter(
    (item) =>
      item.employeeId === employee.id &&
      item.effectiveDate.slice(0, 7) > month &&
      item.effectiveDate <= MOCK_TODAY,
  );
  const future = increments.filter(
    (item) =>
      item.employeeId === employee.id &&
      item.effectiveDate > MOCK_TODAY &&
      item.effectiveDate.slice(0, 7) <= month,
  );
  return (
    employee.baseSalary -
    later.reduce((sum, item) => sum + item.amount, 0) +
    future.reduce((sum, item) => sum + item.amount, 0)
  );
}

export function lateRecords(
  records: AttendanceRecord[],
  employee: Employee,
  month: string,
  policy: SalaryPolicy,
) {
  const seenDates = new Set<string>();
  return records
    .filter(
      (record) =>
        record.employeeId === employee.id &&
        record.date.startsWith(month) &&
        record.status !== "leave" &&
        record.status !== "weekly_off" &&
        record.checkIn &&
        isLate(record.checkIn, employee.officeStart, policy.graceMinutes),
    )
    .filter((record) => {
      if (seenDates.has(record.date)) return false;
      seenDates.add(record.date);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function payrollRows(
  employees: Employee[],
  work: WorkData,
  admin: AdminData,
  month: string,
): PayrollRow[] {
  const finalized = admin.finalized.find((item) => item.month === month);
  if (finalized) return finalized.rows;
  return employees.map((employee) => {
    const totals = sumPoints(
      work.points.filter((point) => point.employeeId === employee.id && point.date.startsWith(month)),
    );
    const lateDays = lateRecords(work.attendance, employee, month, admin.settings).length;
    return {
      employeeId: employee.id,
      lateDays,
      paidLeaveDays: paidLeaveDays(work.attendance, employee.id, month),
      pointsEarned: totals.earned,
      pointsDeducted: totals.deducted,
      ...calculateSalary(
        {
          base: baseForMonth(employee, month, admin.increments, admin.salaryHistory ?? []),
          pointsEarned: totals.earned,
          pointsDeducted: totals.deducted,
          lateDays,
        },
        admin.settings,
      ),
    };
  });
}

export function payrollTotals(rows: PayrollRow[]) {
  return rows.reduce(
    (total, row) => ({
      base: total.base + row.base,
      bonus: total.bonus + row.bonus,
      pointDeductions: total.pointDeductions + row.pointDeductions,
      lateDeductions: total.lateDeductions + row.lateDeductions,
      net: total.net + row.net,
    }),
    {
      base: 0,
      bonus: 0,
      pointDeductions: 0,
      lateDeductions: 0,
      net: 0,
    },
  );
}

export function lateGroups(records: AttendanceRecord[], base: number, policy: SalaryPolicy) {
  const groups: {
    records: AttendanceRecord[];
    deducted: boolean;
    amount: number;
    from: number;
    to: number;
  }[] = [];
  for (let index = 0; index < records.length; index += policy.latesPerDeduction) {
    const items = records.slice(index, index + policy.latesPerDeduction);
    const deducted = items.length === policy.latesPerDeduction;
    // Allocate rounding differences using the same helper as the payroll total.
    const amount = deducted
      ? lateDeduction(base, index + policy.latesPerDeduction, policy) - lateDeduction(base, index, policy)
      : 0;
    groups.push({
      records: items,
      deducted,
      amount,
      from: index + 1,
      to: index + policy.latesPerDeduction,
    });
  }
  return groups;
}

export function reportStatus(report: DailyReport) {
  if (!report.submittedAt) return "missing";
  return report.submittedAt.slice(0, 10) > report.date ? "late" : "submitted";
}

export function reportCounts(reports: DailyReport[]) {
  return {
    submitted: reports.filter((report) => Boolean(report.submittedAt)).length,
    late: reports.filter((report) => reportStatus(report) === "late").length,
    missing: reports.filter((report) => reportStatus(report) === "missing").length,
  };
}

export function visibleMessages(messages: ComplaintMessage[], role: UserRole) {
  return messages.filter((message) => role === "admin" || !message.internal);
}
