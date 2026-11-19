import type { DashboardData } from "@/lib/api/admin-types";
import type { AttendanceRecord, Employee, SalaryPolicy } from "@/types";
import type { WorkData } from "@/lib/api/work-types";
import { addDays } from "@/lib/format";
import { isLate } from "@/lib/payroll";
import { isScheduledDay } from "./leave";
import { overtimeMinutes } from "./work";
import { todayDate } from "@/lib/clock";

export function dashboardTotals(data: DashboardData, today = todayDate()) {
  const pending = data.tasks.filter((task) => task.status !== "done");
  const workingDays = data.attendance.filter((day) => !day.weeklyOff);
  const records = workingDays.flatMap((day) => day.records);
  const present = records.filter((record) => record.status === "on_time" || record.status === "late").length;
  return {
    pending: data.taskTotals?.pending ?? pending.length,
    overdue: data.taskTotals?.overdue ?? pending.filter((task) => task.due < today).length,
    dueWeek:
      data.taskTotals?.dueWeek ??
      pending.filter((task) => task.due >= today && task.due <= addDays(today, 5)).length,
    overtimeMinutes: data.overtime.reduce((sum, entry) => sum + entry.minutes, 0),
    overtimeEmployees: new Set(data.overtime.map((entry) => entry.employeeId)).size,
    overtimePending: data.overtime.filter((entry) => entry.pending).length,
    averagePresent: records.length ? Math.round((present / records.length) * 100) : 0,
    lateWeek: records.filter((record) => record.status === "late").length,
    absentWeek: records.filter((record) => record.status === "absent").length,
  };
}

export function attendanceSeries(
  records: AttendanceRecord[],
  employees: Employee[],
  policy: SalaryPolicy,
  today: string,
  count: number,
): DashboardData["attendance"] {
  return Array.from({ length: count }, (_, index) => {
    const date = addDays(today, index - count + 1);
    const day = records.filter((r) => r.date === date);
    return {
      date,
      weeklyOff: employees.length > 0 && employees.every((e) => !isScheduledDay(e, date)),
      records: day.flatMap((record) => {
        const employee = employees.find((e) => e.id === record.employeeId);
        if (!employee || record.status === "weekly_off") return [];
        const status: Employee["todayStatus"] =
          record.status === "leave"
            ? "leave"
            : !record.checkIn
              ? "absent"
              : isLate(record.checkIn, employee.officeStart, policy.graceMinutes)
                ? "late"
                : "on_time";
        return [{ employeeId: employee.id, status }];
      }),
    };
  });
}

export function dashboardComparisons(
  work: WorkData,
  employees: Employee[],
  policy: SalaryPolicy,
  today: string,
) {
  const days = attendanceSeries(work.attendance, employees, policy, today, 2);
  const count = (index: number, lateOnly: boolean) =>
    days[index].records.filter((r) =>
      lateOnly ? r.status === "late" : r.status === "on_time" || r.status === "late",
    ).length;
  const yesterday = addDays(today, -1);
  const hasPrevious = days[0].records.length > 0;
  const currentWeek = work.overtime.filter((r) => r.date >= addDays(today, -6) && r.date <= today);
  const previousWeek = work.overtime.filter(
    (r) => r.date >= addDays(today, -13) && r.date <= addDays(today, -7),
  );
  const pending = work.tasks.filter((task) => task.status !== "done");
  const previousPending = work.tasks.filter(
    (task) =>
      (!task.createdAt || task.createdAt.slice(0, 10) <= yesterday) &&
      (!task.completed || task.completed > yesterday),
  );
  const auditedTasks = work.tasks.every((task) => Boolean(task.createdAt));
  return {
    trends: {
      present: hasPrevious ? count(1, false) - count(0, false) : null,
      late: hasPrevious ? count(1, true) - count(0, true) : null,
      overtimeMinutes: previousWeek.length
        ? currentWeek.reduce((sum, r) => sum + overtimeMinutes(r), 0) -
          previousWeek.reduce((sum, r) => sum + overtimeMinutes(r), 0)
        : null,
      pending: auditedTasks ? pending.length - previousPending.length : null,
    },
    taskTotals: {
      pending: pending.length,
      overdue: pending.filter((task) => task.due < today).length,
      dueWeek: pending.filter((task) => task.due >= today && task.due <= addDays(today, 6)).length,
    },
    overtime: currentWeek.map((row) => ({
      employeeId: row.employeeId,
      minutes: overtimeMinutes(row),
      pending: row.status === "pending",
    })),
  };
}

export function kpiLeaders(employees: Employee[], data: DashboardData) {
  return employees
    .map((employee) => {
      const summary = data.summaries.find((s) => s.employeeId === employee.id);
      return { employee, points: summary ? summary.pointsEarned - summary.pointsDeducted : 0 };
    })
    .sort((a, b) => b.points - a.points || a.employee.fullName.localeCompare(b.employee.fullName));
}
