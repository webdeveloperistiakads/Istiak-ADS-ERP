import type { Employee } from "@/types";

export interface EmployeeFilters {
  search: string;
  departmentId: string;
  roleId: string;
  status: "all" | Employee["status"];
}

export function employeeTotals(employees: Employee[]) {
  return {
    total: employees.length,
    active: employees.filter((e) => e.status === "active").length,
    leave: employees.filter((e) => e.status === "on_leave").length,
    present: employees.filter((e) => e.todayStatus === "on_time" || e.todayStatus === "late").length,
    late: employees.filter((e) => e.todayStatus === "late").length,
    absent: employees.filter((e) => e.todayStatus === "absent").length,
  };
}

export function employeeCounts(employees: Employee[], field: "departmentId" | "roleId") {
  return employees.reduce<Record<string, number>>((counts, employee) => {
    counts[employee[field]] = (counts[employee[field]] ?? 0) + 1;
    return counts;
  }, {});
}

export function filterEmployees(employees: Employee[], filters: EmployeeFilters) {
  const search = filters.search.trim().toLowerCase().replace(/^@/, "");
  return employees.filter(
    (e) =>
      (!search || [e.fullName, e.username, e.id].some((value) => value.toLowerCase().includes(search))) &&
      (filters.departmentId === "all" || e.departmentId === filters.departmentId) &&
      (filters.roleId === "all" || e.roleId === filters.roleId) &&
      (filters.status === "all" || e.status === filters.status),
  );
}

export function isUsernameAvailable(username: string, employees: Employee[], excludeId?: string) {
  const value = username.trim().toLowerCase();
  return (
    Boolean(value) &&
    // The mock admin's login is not an employee record; production has no such name.
    !(process.env.NODE_ENV !== "production" && value === "sadia.karim") &&
    !employees.some((e) => e.id !== excludeId && e.username.toLowerCase() === value)
  );
}

export function generateUsername(fullName: string, employees: Employee[], excludeId?: string) {
  const base =
    fullName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .join(".")
      .slice(0, 34) || "employee";
  let username = base;
  let suffix = 2;
  while (!isUsernameAvailable(username, employees, excludeId)) username = `${base}${suffix++}`;
  return username;
}

export function nextEmployeeId(employees: Employee[]) {
  return `IA-${Math.max(1000, ...employees.map((e) => Number(e.id.slice(3)) || 0)) + 1}`;
}

/** Temporary passwords use browser crypto; the server keeps only the hash and forces a change. */
export function generateTempPassword() {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(9));
  return "Ads@" + Array.from(bytes, (n) => alphabet[n % alphabet.length]).join("") + "7";
}

/** Quote all fields and neutralize spreadsheet formula prefixes. */
export function employeesCsv(
  employees: Employee[],
  departmentName: (id: string) => string,
  roleName: (id: string) => string,
) {
  const cell = (value: string) =>
    '"' + (/^[=+\-@\t\r]/.test(value) ? "'" : "") + value.replace(/"/g, '""') + '"';
  return [
    ["ID", "Name", "Username", "Department", "Role / Post", "Status"],
    ...employees.map((e) => [
      e.id,
      e.fullName,
      e.username,
      departmentName(e.departmentId),
      roleName(e.roleId),
      e.status,
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
