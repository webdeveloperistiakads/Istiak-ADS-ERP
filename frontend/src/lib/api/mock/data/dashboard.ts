import type { DashboardData } from "@/lib/api/admin-types";
import type { Employee } from "@/types";
import { monthlySummaries } from "./organization";

export function dashboardData(employees: Employee[]): DashboardData {
  // Previous days have per-person records, rather than precomputed screen totals.
  const days: [string, number, number, boolean][] = [
    ["2026-11-04", 3, 2, false],
    ["2026-11-05", 3, 1, false],
    ["2026-11-06", 0, 0, true],
    ["2026-11-07", 3, 2, false],
    ["2026-11-08", 1, 1, false],
    ["2026-11-09", 2, 2, false],
  ];
  const attendance = days.map(([date, late, absent, weeklyOff]) => ({
    date,
    weeklyOff,
    records: weeklyOff
      ? []
      : employees.map((e, i) => ({
          employeeId: e.id,
          status: (i < absent ? "absent" : i < absent + late ? "late" : "on_time") as Employee["todayStatus"],
        })),
  }));
  attendance.push({
    date: "2026-11-10",
    weeklyOff: false,
    records: employees.map((e) => ({ employeeId: e.id, status: e.todayStatus })),
  });
  return {
    attendance,
    summaries: monthlySummaries,
    overtime: employees
      .slice(0, 11)
      .map((e, i) => ({ employeeId: e.id, minutes: i === 10 ? 390 : 240, pending: i < 4 })),
    tasks: [
      {
        id: "T1",
        employeeId: "IA-1024",
        title: "dashboard.task1",
        when: "dashboard.taskTime1",
        due: "2026-11-10",
        status: "blocked",
      },
      {
        id: "T2",
        employeeId: "IA-1002",
        title: "dashboard.task2",
        when: "dashboard.taskTime2",
        due: "2026-11-11",
        status: "in_progress",
      },
      {
        id: "T3",
        employeeId: "IA-1001",
        title: "dashboard.task3",
        when: "dashboard.taskTime3",
        due: "2026-11-12",
        status: "in_progress",
      },
      {
        id: "T4",
        employeeId: "IA-1007",
        title: "dashboard.task4",
        when: "dashboard.taskTime4",
        due: "2026-11-14",
        status: "pending",
      },
      {
        id: "T5",
        employeeId: "IA-1009",
        title: "dashboard.task5",
        when: "dashboard.taskTime5",
        due: "2026-11-15",
        status: "pending",
      },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `T${i + 6}`,
        employeeId: employees[i].id,
        title: "dashboard.task3" as const,
        when: "dashboard.taskTime3" as const,
        due: i < 4 ? "2026-11-09" : "2026-11-19",
        status: "pending" as const,
      })),
    ],
    activity: [
      { employeeId: "IA-1002", points: 2, reason: "dashboard.reason1", when: "16:42" },
      { employeeId: "IA-1003", points: 3, reason: "dashboard.reason2", when: "14:15" },
      { employeeId: "IA-1011", points: -1, reason: "dashboard.reason3", when: "10:24" },
      { employeeId: "IA-1019", points: -1, reason: "dashboard.reason4", when: "10:31" },
      { employeeId: "IA-1001", points: 5, reason: "dashboard.reason5", when: "mon" },
      { employeeId: "IA-1007", points: -1, reason: "dashboard.reason6", when: "mon" },
    ],
    complaints: [
      { employeeId: "IA-1016", title: "dashboard.complaint1", when: "dashboard.ago35", status: "review" },
      { employeeId: "IA-1015", title: "dashboard.complaint2", when: "dashboard.ago2h", status: "review" },
      { title: "dashboard.complaint3", when: "dashboard.yesterday", status: "review" },
      { employeeId: "IA-1013", title: "dashboard.complaint4", when: "dashboard.mon", status: "review" },
      { employeeId: "IA-1011", title: "dashboard.complaint5", when: "dashboard.nov6", status: "resolved" },
    ],
  };
}
