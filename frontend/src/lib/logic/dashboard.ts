import type { DashboardData } from "@/lib/api/admin-types";
import type { Employee } from "@/types";
import { MOCK_TODAY } from "@/lib/clock";

export function dashboardTotals(data: DashboardData) {
  const pending = data.tasks.filter((task) => task.status !== "done");
  const workingDays = data.attendance.filter((day) => !day.weeklyOff);
  const records = workingDays.flatMap((day) => day.records);
  const present = records.filter((record) => record.status === "on_time" || record.status === "late").length;
  return {
    pending: pending.length,
    overdue: pending.filter((task) => task.due < MOCK_TODAY).length,
    dueWeek: pending.filter((task) => task.due >= MOCK_TODAY && task.due <= "2026-11-15").length,
    overtimeMinutes: data.overtime.reduce((sum, entry) => sum + entry.minutes, 0),
    overtimeEmployees: new Set(data.overtime.map((entry) => entry.employeeId)).size,
    overtimePending: data.overtime.filter((entry) => entry.pending).length,
    averagePresent: records.length ? Math.round((present / records.length) * 100) : 0,
    lateWeek: records.filter((record) => record.status === "late").length,
    absentWeek: records.filter((record) => record.status === "absent").length,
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
