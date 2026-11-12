import { employeesCsv } from "@/lib/employees";
import type { Department, Employee, JobRole } from "@/types";

export function exportEmployees(employees: Employee[], departments: Department[], roles: JobRole[]) {
  const csv = employeesCsv(
    employees,
    (id) => departments.find((d) => d.id === id)?.name ?? id,
    (id) => roles.find((r) => r.id === id)?.name ?? id,
  );
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "istiak-employees.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
