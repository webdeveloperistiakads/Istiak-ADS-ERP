import { calculateSalary } from "@/lib/payroll";
import type { SessionUser } from "@/types";
import { ApiError, type ApiClient } from "../types";
import { departments, employees, monthlySummaries, roles, settings } from "./data/organization";
import { rahimAttendance, rahimPoints } from "./data/rahim";
import { notifications, shellStatus } from "./data/shell";

/**
 * MOCK ADAPTER — NOT REAL AUTHENTICATION.
 * No password is checked and nothing here is a security boundary. The username
 * alone picks the panel so the UI can be built before the backend exists:
 *   sadia.karim    → admin panel
 *   ayesha.siddika → employee, first-login flow (temporary password)
 *   anything else  → employee panel as Rahim Uddin
 * Only the username is kept (sessionStorage) so a reload stays signed in.
 */
const SESSION_KEY = "ia.mock.username";
const ADMIN_USERNAME = "sadia.karim";
const FIRST_LOGIN_USERNAME = "ayesha.siddika";
const DEFAULT_EMPLOYEE_USERNAME = "rahim.uddin";

function delay<T>(value: T, ms = 120): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
}

function resolveUser(username: string): SessionUser {
  if (username === ADMIN_USERNAME) {
    return {
      username,
      role: "admin",
      fullName: "Sadia Karim",
      subtitle: "Admin · HR & Operations",
      avatarTone: "sky",
      firstLogin: false,
    };
  }
  const employeeUsername =
    username === FIRST_LOGIN_USERNAME ? FIRST_LOGIN_USERNAME : DEFAULT_EMPLOYEE_USERNAME;
  const employee = employees.find((item) => item.username === employeeUsername)!;
  const role = roles.find((item) => item.id === employee.roleId)!.name;
  const department = departments.find((item) => item.id === employee.departmentId)!.name;
  return {
    username: employee.username,
    role: "employee",
    fullName: employee.fullName,
    subtitle: `${role} · ${department}`,
    avatarTone: employee.avatarTone,
    employeeId: employee.id,
    firstLogin: employeeUsername === FIRST_LOGIN_USERNAME,
  };
}

function currentUser(): SessionUser | null {
  try {
    const username = window.sessionStorage.getItem(SESSION_KEY);
    return username ? resolveUser(username) : null;
  } catch {
    return null;
  }
}

export const mockAdapter: ApiClient = {
  auth: {
    me: () => delay(currentUser()),
    login: (username) => {
      const name = username.trim().toLowerCase();
      if (!name) return Promise.reject(new ApiError("Username is required.", 422, "validation"));
      window.sessionStorage.setItem(SESSION_KEY, name);
      return delay(resolveUser(name));
    },
    logout: () => {
      window.sessionStorage.removeItem(SESSION_KEY);
      return delay(undefined);
    },
  },
  settings: { get: () => delay(settings) },
  shell: {
    status: () => delay(shellStatus),
    notifications: () => delay(notifications[currentUser()?.role ?? "employee"]),
  },
  departments: { list: () => delay(departments) },
  roles: { list: () => delay(roles) },
  employees: {
    list: () => delay(employees),
    get: (id) => delay(employees.find((item) => item.id === id) ?? null),
  },
  points: {
    listForEmployee: (employeeId, month) =>
      delay(
        rahimPoints.filter(
          (item) => item.employeeId === employeeId && item.date.startsWith(month),
        ),
      ),
  },
  attendance: {
    listForEmployee: (employeeId, month) =>
      delay(
        rahimAttendance.filter(
          (item) => item.employeeId === employeeId && item.date.startsWith(month),
        ),
      ),
  },
  salary: {
    breakdown: (employeeId, month) => {
      const employee = employees.find((item) => item.id === employeeId);
      const summary = monthlySummaries.find(
        (item) => item.employeeId === employeeId && item.month === month,
      );
      if (!employee || !summary) return delay(null);
      return delay(calculateSalary({ base: employee.baseSalary, ...summary }, settings));
    },
  },
};
