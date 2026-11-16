import { describe, expect, it } from "vitest";
import {
  employeeCounts,
  employeeTotals,
  employeesCsv,
  filterEmployees,
  generateTempPassword,
  generateUsername,
  isUsernameAvailable,
  nextEmployeeId,
} from "@/lib/employees";
import { isPasswordValid } from "@/lib/auth/password-rules";
import {
  createEmployeeSchema,
  departmentSchema,
  editEmployeeSchema,
  employeeSchema,
  roleSchema,
  type EmployeeValues,
} from "@/lib/schemas/people";
import { dashboardTotals, kpiLeaders } from "@/lib/logic/dashboard";
import { employees } from "./data/organization";
import { dashboardData } from "./data/dashboard";

const filters = { search: "", departmentId: "all", roleId: "all", status: "all" as const };
const valid: EmployeeValues = {
  id: "IA-1029",
  fullName: "Sajid Hossain",
  username: "sajid.hossain",
  tempPassword: "Ads@7k2Q9m",
  departmentId: "graphic-design",
  roleId: "graphic-designer",
  joiningDate: "2026-11-15",
  baseSalary: 22000,
  fingerprintId: "STL-0429",
  reportsTo: "IA-1001",
  workingHours: 9,
  officeStart: "10:00",
  officeEnd: "19:00",
  graceMinutes: 10,
  weeklyOff: ["fri"],
  status: "active",
};

describe("Phase 3 people totals", () => {
  it("reconciles the full roster and department distribution", () => {
    expect(employeeTotals(employees)).toEqual({
      total: 27,
      active: 25,
      leave: 2,
      present: 24,
      late: 3,
      absent: 1,
    });
    expect(employeeCounts(employees, "departmentId")).toEqual({
      "digital-marketing": 7,
      "graphic-design": 5,
      "video-editing": 5,
      "web-development": 4,
      "sales-content": 6,
    });
    expect(new Set(employees.map((e) => e.id)).size).toBe(employees.length);
    expect(new Set(employees.map((e) => e.username)).size).toBe(employees.length);
    expect(Object.values(employeeCounts(employees, "roleId")).reduce((a, b) => a + b, 0)).toBe(
      employees.length,
    );
  });

  it("recalculates after adding or moving an employee", () => {
    const added = {
      ...employees[0],
      id: "IA-1029",
      departmentId: "hr-operations",
      roleId: "new-role",
      status: "on_leave" as const,
      todayStatus: "leave" as const,
    };
    expect(employeeTotals([...employees, added]).leave).toBe(3);
    expect(employeeCounts([...employees, added], "departmentId")["hr-operations"]).toBe(1);
    expect(employeeCounts([...employees, added], "roleId")["new-role"]).toBe(1);
    expect(employeeTotals([])).toEqual({ total: 0, active: 0, leave: 0, present: 0, late: 0, absent: 0 });
  });

  it("combines case-insensitive search, department, role and account status", () => {
    expect(filterEmployees(employees, { ...filters, search: " @RAHIM.UDDIN " }).map((e) => e.id)).toEqual([
      "IA-1024",
    ]);
    expect(
      filterEmployees(employees, { ...filters, search: "ia-1024", departmentId: "graphic-design" }),
    ).toHaveLength(0);
    expect(filterEmployees(employees, { ...filters, status: "on_leave" })).toHaveLength(2);
    expect(
      filterEmployees(employees, { ...filters, departmentId: "sales-content", status: "active" }),
    ).toHaveLength(5);
    expect(
      filterEmployees(employees, { ...filters, roleId: "media-buyer" }).every(
        (e) => e.roleId === "media-buyer",
      ),
    ).toBe(true);
  });

  it("derives dashboard figures and podium from records", () => {
    const data = dashboardData(employees);
    expect(dashboardTotals(data)).toMatchObject({
      pending: 12,
      overdue: 4,
      dueWeek: 5,
      overtimeMinutes: 2790,
      overtimeEmployees: 11,
      overtimePending: 4,
    });
    expect(
      kpiLeaders(employees, data)
        .slice(0, 3)
        .map((e) => [e.employee.id, e.points]),
    ).toEqual([
      ["IA-1001", 24],
      ["IA-1002", 21],
      ["IA-1003", 19],
    ]);
    const totals = dashboardTotals({ ...data, tasks: [], overtime: [], attendance: [] });
    expect(totals).toMatchObject({
      pending: 0,
      overtimeMinutes: 0,
      averagePresent: 0,
      lateWeek: 0,
      absentWeek: 0,
    });
  });
});

describe("employee credentials and CSV", () => {
  it("generates unique usernames and excludes the edited record", () => {
    expect(generateUsername(" Rahim Uddin ", employees)).toBe("rahim.uddin2");
    expect(generateUsername("Rahim Uddin", employees, "IA-1024")).toBe("rahim.uddin");
    expect(generateUsername("  ", employees)).toBe("employee");
    expect(isUsernameAvailable("RAHIM.UDDIN", employees)).toBe(false);
    expect(isUsernameAvailable("sadia.karim", employees)).toBe(false);
    expect(isUsernameAvailable("", employees)).toBe(false);
    expect(nextEmployeeId(employees)).toBe("IA-1029");
  });
  it("generates strong, varying temporary passwords", () => {
    const passwords = Array.from({ length: 30 }, generateTempPassword);
    expect(passwords.every(isPasswordValid)).toBe(true);
    expect(new Set(passwords).size).toBe(passwords.length);
  });
  it("quotes CSV content and neutralizes formulas", () => {
    const csv = employeesCsv(
      [{ ...employees[0], fullName: '=HYPERLINK("x")' }],
      () => "Design, graphics",
      () => "Designer",
    );
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
    expect(csv).toContain('"Design, graphics"');
  });
});

describe("employee and catalog validation", () => {
  it("accepts complete creation, permits no password on edit and strips credentials from employee data", () => {
    expect(createEmployeeSchema.safeParse(valid).success).toBe(true);
    expect(employeeSchema.parse(valid)).not.toHaveProperty("tempPassword");
    expect(editEmployeeSchema.safeParse({ ...valid, tempPassword: "" }).success).toBe(true);
    expect(createEmployeeSchema.safeParse({ ...valid, tempPassword: "weak" }).success).toBe(false);
  });
  it.each([
    { id: "1029" },
    { fullName: " " },
    { username: "With Spaces" },
    { departmentId: "" },
    { roleId: "" },
    { baseSalary: -1 },
    { baseSalary: NaN },
    { workingHours: 0 },
    { graceMinutes: 61 },
    { graceMinutes: 1.5 },
    { officeEnd: "09:00" },
    { officeStart: "25:00" },
    { workingHours: 10 },
    { weeklyOff: [] },
    { joiningDate: "2026-02-30" },
    { reportsTo: "IA-1029" },
  ])("rejects invalid form values: %j", (patch) => {
    expect(createEmployeeSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
  it("validates department and role names and required role department", () => {
    expect(departmentSchema.safeParse({ name: " " }).success).toBe(false);
    expect(departmentSchema.parse({ name: " Design " })).toEqual({ name: "Design" });
    expect(roleSchema.safeParse({ name: "Designer", departmentId: "" }).success).toBe(false);
  });
});
