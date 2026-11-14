import { afterEach, describe, expect, it, vi } from "vitest";
import { mockAdapter } from "./mock-adapter";

const RAHIM = "IA-1024";
const OTHER = "IA-1001";

function session() {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
}

async function signInRahim() {
  await mockAdapter.auth.login("rahim.uddin", "Ember@Field9");
  await mockAdapter.auth.verifyCode("739184");
}

async function signInAdmin() {
  await mockAdapter.auth.login("sadia.karim", "Glass@Sky7");
  await mockAdapter.auth.verifyCode("739184");
}

afterEach(() => vi.unstubAllGlobals());

describe("access checks: signed-out, employee and admin calls for each method", () => {
  describe("company-wide methods require an admin session", () => {
    it("rejects signed-out callers with 401 unauthenticated", async () => {
      session();
      const unauth = { status: 401, code: "unauthenticated" };

      await expect(mockAdapter.admin.get()).rejects.toMatchObject(unauth);
      await expect(
        mockAdapter.admin.execute({ kind: "reply", id: "C-1001", body: "Hi", internal: false }),
      ).rejects.toMatchObject(unauth);
      await expect(mockAdapter.work.get()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.work.execute({ kind: "sync" })).rejects.toMatchObject(unauth);
      await expect(mockAdapter.settings.get()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.shell.status()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.departments.list()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.departments.save({ name: "New Dept" })).rejects.toMatchObject(unauth);
      await expect(mockAdapter.roles.list()).rejects.toMatchObject(unauth);
      await expect(
        mockAdapter.roles.save({ name: "New Role", departmentId: "digital-marketing" }),
      ).rejects.toMatchObject(unauth);
      await expect(mockAdapter.dashboard.get()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.employees.list()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.employees.get(RAHIM)).rejects.toMatchObject(unauth);
      await expect(mockAdapter.employees.usernameAvailable("test.user")).rejects.toMatchObject(unauth);
      await expect(
        mockAdapter.employees.save({
          id: "IA-9999",
          fullName: "Test Person",
          username: "test.person",
          departmentId: "digital-marketing",
          roleId: "digital-marketer",
          fingerprintId: "FP-9999",
          reportsTo: "",
          status: "active",
          joiningDate: "2026-11-01",
          baseSalary: 30000,
          weeklyOff: ["fri"],
          officeStart: "10:00",
          officeEnd: "18:00",
          graceMinutes: 10,
          workingHours: 8,
        }),
      ).rejects.toMatchObject(unauth);
    });

    it("rejects employee callers with 403 forbidden", async () => {
      session();
      await signInRahim();
      const forbidden = { status: 403, code: "forbidden" };

      await expect(mockAdapter.admin.get()).rejects.toMatchObject(forbidden);
      await expect(
        mockAdapter.admin.execute({ kind: "reply", id: "C-1001", body: "Hi", internal: false }),
      ).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.work.get()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.work.execute({ kind: "sync" })).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.settings.get()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.shell.status()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.departments.list()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.departments.save({ name: "New Dept" })).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.roles.list()).rejects.toMatchObject(forbidden);
      await expect(
        mockAdapter.roles.save({ name: "New Role", departmentId: "digital-marketing" }),
      ).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.dashboard.get()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.employees.list()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.employees.get(RAHIM)).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.employees.usernameAvailable("test.user")).rejects.toMatchObject(forbidden);
      await expect(
        mockAdapter.employees.save({
          id: "IA-9999",
          fullName: "Test Person",
          username: "test.person",
          departmentId: "digital-marketing",
          roleId: "digital-marketer",
          fingerprintId: "FP-9999",
          reportsTo: "",
          status: "active",
          joiningDate: "2026-11-01",
          baseSalary: 30000,
          weeklyOff: ["fri"],
          officeStart: "10:00",
          officeEnd: "18:00",
          graceMinutes: 10,
          workingHours: 8,
        }),
      ).rejects.toMatchObject(forbidden);
    });

    it("allows admin callers for all company-wide methods", async () => {
      session();
      await signInAdmin();

      await expect(mockAdapter.admin.get()).resolves.toBeDefined();
      await expect(mockAdapter.work.get()).resolves.toBeDefined();
      await expect(mockAdapter.settings.get()).resolves.toMatchObject({ pointValue: 100 });
      await expect(mockAdapter.shell.status()).resolves.toMatchObject({ scannerOnline: true });
      await expect(mockAdapter.departments.list()).resolves.toHaveLength(6);
      await expect(mockAdapter.roles.list()).resolves.toHaveLength(13);
      await expect(mockAdapter.dashboard.get()).resolves.toBeDefined();
      await expect(mockAdapter.employees.list()).resolves.toHaveLength(27);
      await expect(mockAdapter.employees.get(RAHIM)).resolves.toMatchObject({ id: RAHIM });
      await expect(mockAdapter.employees.usernameAvailable("new.admin.user")).resolves.toBe(true);
    });
  });

  describe("per-person methods (points, attendance, salary breakdown)", () => {
    it("rejects signed-out callers with 401 unauthenticated", async () => {
      session();
      const unauth = { status: 401, code: "unauthenticated" };

      await expect(mockAdapter.points.listForEmployee(RAHIM, "2026-11")).rejects.toMatchObject(unauth);
      await expect(mockAdapter.attendance.listForEmployee(RAHIM, "2026-11")).rejects.toMatchObject(unauth);
      await expect(mockAdapter.salary.breakdown(RAHIM, "2026-11")).rejects.toMatchObject(unauth);
    });

    it("allows employees to read only their own data and hides another person's as 404", async () => {
      session();
      await signInRahim();
      const missing = { status: 404, code: "not_found" };

      // Own data succeeds
      await expect(mockAdapter.points.listForEmployee(RAHIM, "2026-11")).resolves.toBeDefined();
      await expect(mockAdapter.attendance.listForEmployee(RAHIM, "2026-11")).resolves.toBeDefined();
      await expect(mockAdapter.salary.breakdown(RAHIM, "2026-11")).resolves.toBeDefined();

      // Another person's data answers exactly like an ID that does not exist
      await expect(mockAdapter.points.listForEmployee(OTHER, "2026-11")).rejects.toMatchObject(missing);
      await expect(mockAdapter.attendance.listForEmployee(OTHER, "2026-11")).rejects.toMatchObject(missing);
      await expect(mockAdapter.salary.breakdown(OTHER, "2026-11")).rejects.toMatchObject(missing);
      await expect(mockAdapter.points.listForEmployee("IA-0000", "2026-11")).rejects.toMatchObject(missing);
    });

    it("allows admin to read any employee's data", async () => {
      session();
      await signInAdmin();

      await expect(mockAdapter.points.listForEmployee(RAHIM, "2026-11")).resolves.toBeDefined();
      await expect(mockAdapter.points.listForEmployee(OTHER, "2026-11")).resolves.toBeDefined();
      await expect(mockAdapter.attendance.listForEmployee(RAHIM, "2026-11")).resolves.toBeDefined();
      await expect(mockAdapter.salary.breakdown(RAHIM, "2026-11")).resolves.toBeDefined();
    });
  });

  describe("employee panel methods (me.get and me.execute)", () => {
    it("rejects signed-out callers with 401 unauthenticated", async () => {
      session();
      const unauth = { status: 401, code: "unauthenticated" };

      await expect(mockAdapter.me.get()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.me.execute({ kind: "moveAuthenticator" })).rejects.toMatchObject(unauth);
    });

    it("allows signed-in employee to access own me data and commands", async () => {
      session();
      await signInRahim();

      await expect(mockAdapter.me.get()).resolves.toMatchObject({ employee: { id: RAHIM } });
      await expect(mockAdapter.me.execute({ kind: "moveAuthenticator" })).resolves.toBeDefined();
    });

    it("rejects admin callers with 403 forbidden", async () => {
      session();
      await signInAdmin();
      const forbidden = { status: 403, code: "forbidden" };

      await expect(mockAdapter.me.get()).rejects.toMatchObject(forbidden);
      await expect(mockAdapter.me.execute({ kind: "moveAuthenticator" })).rejects.toMatchObject(forbidden);
    });
  });

  describe("notifications methods (shell.notifications and markNotificationsRead)", () => {
    it("rejects signed-out callers with 401 unauthenticated", async () => {
      session();
      const unauth = { status: 401, code: "unauthenticated" };

      await expect(mockAdapter.shell.notifications()).rejects.toMatchObject(unauth);
      await expect(mockAdapter.shell.markNotificationsRead()).rejects.toMatchObject(unauth);
    });

    it("allows employee and returns employee notifications", async () => {
      session();
      await signInRahim();

      await expect(mockAdapter.shell.notifications()).resolves.toBeDefined();
      await expect(mockAdapter.shell.markNotificationsRead()).resolves.toBeDefined();
    });

    it("allows admin and returns admin notifications", async () => {
      session();
      await signInAdmin();

      await expect(mockAdapter.shell.notifications()).resolves.toBeDefined();
      await expect(mockAdapter.shell.markNotificationsRead()).resolves.toBeDefined();
    });
  });
});
