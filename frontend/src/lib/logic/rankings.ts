import type { Employee, PointEntry } from "@/types";
import type { RankedEmployee } from "@/lib/api/work-types";
import { addDays } from "@/lib/format";
import { periodRange } from "./period-reports";
import { competitionRanks } from "./productivity";

/** KPI reads the applied ledger only; pending proposals are a separate record type. */
export function rankKpi(
  employees: Employee[],
  points: PointEntry[],
  period: string,
  today: string,
): RankedEmployee[] {
  const kind = period === "weekly" ? "weekly" : "monthly";
  const current = periodRange(kind, today);
  const previous = periodRange(kind, addDays(current.from, -1));
  const inRange = (date: string, range: { from: string; to: string }) =>
    date >= range.from && date <= range.to;
  const rows = (prior: boolean) =>
    competitionRanks(
      employees.map((employee) => ({
        employee: {
          id: employee.id,
          fullName: employee.fullName,
          departmentId: employee.departmentId,
          avatarTone: employee.avatarTone,
        },
        score: points
          .filter(
            (p) =>
              p.employeeId === employee.id &&
              ((period === "all" && !prior) || inRange(p.date, prior ? previous : current)),
          )
          .reduce((sum, point) => sum + point.points, 0),
      })),
    );
  const earlier =
    period === "all" || !points.some((point) => inRange(point.date, previous)) ? [] : rows(true);
  return rows(false).map((row) => ({
    employee: row.employee,
    value: row.score,
    rank: row.rank!,
    previousRank:
      employees.find((e) => e.id === row.employee.id)?.joiningDate &&
      employees.find((e) => e.id === row.employee.id)!.joiningDate! > previous.to
        ? undefined
        : (earlier.find((r) => r.employee.id === row.employee.id)?.rank ?? undefined),
  }));
}
