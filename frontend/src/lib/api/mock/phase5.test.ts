import { afterEach, describe, expect, it, vi } from "vitest";
import {
  lateGroups,
  lateRecords,
  payrollRows,
  payrollTotals,
  baseForMonth,
  isMonthClosed,
  reportStatus,
  reportCounts,
  visibleMessages,
} from "@/lib/logic/admin-c";
import { settingsSchema, incrementSchema, resetSchema, replySchema } from "@/lib/schemas/admin-c";
import { attendanceFlags } from "@/lib/logic/work";
import { initialAdmin } from "./data/admin-c";
import { initialWork } from "./data/work";
import { employees } from "./data/organization";
import {
  executeAdmin,
  readAdmin,
  workWithHistory,
  needsTwoFactorSetup,
  finishTwoFactorReset,
  sessionEmployees,
} from "./admin-c-store";
import { readPeople } from "./store";
import { complaintCounts } from "@/lib/logic/complaints";
import { setComplaintStatus } from "./complaint-store";
import { mockAdapter } from "./mock-adapter";

function session() {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  return storage;
}
afterEach(() => vi.unstubAllGlobals());
describe("payroll rows and totals", () => {
  it("reproduces Rahim's equation and totals every employee's net", () => {
    const admin = initialAdmin();
    const work = initialWork();
    const rows = payrollRows(employees, work, admin, "2026-11");
    expect(rows).toHaveLength(27);
    expect(rows.find((row) => row.employeeId === "IA-1024")).toMatchObject({
      base: 32000,
      bonus: 1800,
      pointDeductions: 500,
      lateDeductions: 1067,
      net: 32233,
      lateDays: 3,
    });
    const totals = payrollTotals(rows);
    expect(totals.net).toBe(totals.base + totals.bonus - totals.pointDeductions - totals.lateDeductions);
    expect(
      rows.every((row) => row.net === row.base + row.bonus - row.pointDeductions - row.lateDeductions),
    ).toBe(true);
    expect(payrollTotals([]).net).toBe(0);
  });
  it("applies the saved grace and cut policy to attendance and payroll together", async () => {
    session();
    await mockAdapter.auth.login("sadia.karim", "Glass@Sky7");
    await mockAdapter.auth.verifyCode("739184");
    const before = readAdmin();
    await executeAdmin({
      kind: "settings",
      value: {
        ...before.settings,
        graceMinutes: 15,
        latesPerDeduction: 3,
        salaryDayDivisor: 30,
        lateKpiEnabled: false,
      },
    });
    const admin = readAdmin();
    const work = workWithHistory();
    const employee = employees.find((item) => item.id === "IA-1024")!;
    const records = lateRecords(work.attendance, employee, "2026-11", admin.settings);
    expect(records).toHaveLength(1);
    expect(
      attendanceFlags(
        work.attendance.find((record) => record.employeeId === employee.id && record.date === "2026-11-09")!,
        employee,
        admin.settings,
      ).late,
    ).toBe(0);
    expect(
      payrollRows(employees, work, admin, "2026-11").find((row) => row.employeeId === employee.id),
    ).toMatchObject({
      lateDays: 1,
      lateDeductions: 0,
      net: 33300,
    });
    expect(sessionEmployees().filter((item) => item.todayStatus === "late")).toHaveLength(3);
    expect(work.rules.find((rule) => rule.id === "R1")).toMatchObject({
      threshold: 15,
      enabled: false,
    });
    await executeAdmin({
      kind: "settings",
      value: {
        ...admin.settings,
        graceMinutes: 30,
      },
    });
    expect(sessionEmployees().filter((item) => item.todayStatus === "late")).toHaveLength(0);
    const dashboard = await mockAdapter.dashboard.get();
    expect(
      dashboard.attendance.flatMap((day) => day.records).filter((record) => record.status === "late"),
    ).toHaveLength(0);
  });
  it("groups complete cuts and pending lates without losing rounding pennies", () => {
    const records = Array.from(
      {
        length: 7,
      },
      (_, index) => ({
        employeeId: "IA-1019",
        date: "2026-11-0" + (index + 1),
        status: "late" as const,
        checkIn: "10:18",
      }),
    );
    const groups = lateGroups(records, 28000, initialAdmin().settings);
    expect(groups.map((group) => group.amount)).toEqual([933, 934, 0]);
    expect(groups.map((group) => group.deducted)).toEqual([true, true, false]);
    expect(groups.at(-1)?.records).toHaveLength(1);
    expect(lateGroups([], 28000, initialAdmin().settings)).toEqual([]);
  });
  it("reconstructs historical bases and calculates the four-month chart", () => {
    const admin = initialAdmin();
    const employee = employees.find((item) => item.id === "IA-1024")!;
    expect(baseForMonth(employee, "2025-06", admin.increments)).toBe(24000);
    expect(baseForMonth(employee, "2025-08", admin.increments)).toBe(28000);
    const work = initialWork();
    work.points.push(...admin.historicalPoints);
    const nets = ["2026-08", "2026-09", "2026-10", "2026-11"].map(
      (month) =>
        payrollRows(employees, work, admin, month).find((row) => row.employeeId === employee.id)!.net,
    );
    expect(nets).toEqual([33200, 32700, 34100, 32233]);
  });
  it("blocks open-month finalization and retains closed payroll snapshots", async () => {
    session();
    expect(isMonthClosed("2026-11")).toBe(false);
    expect(isMonthClosed("2026-10")).toBe(true);
    expect(isMonthClosed("2026-13")).toBe(false);
    await expect(
      executeAdmin({
        kind: "finalize",
        month: "2026-11",
      }),
    ).rejects.toThrow();
    const saved = await executeAdmin({
      kind: "finalize",
      month: "2026-10",
    });
    const before = saved.finalized[0].rows;
    const changed = {
      ...saved,
      settings: {
        ...saved.settings,
        pointValue: 200,
        salaryDayDivisor: 30,
      },
    };
    expect(payrollRows(employees, workWithHistory(), changed, "2026-10")).toEqual(before);
    expect(saved.finalized[0].policy.pointValue).toBe(100);
    await expect(
      executeAdmin({
        kind: "finalize",
        month: "2026-10",
      }),
    ).rejects.toThrow();
  });
  it("saves increments while preserving historical base salaries", async () => {
    session();
    await executeAdmin({
      kind: "increment",
      employeeId: "IA-1024",
      amount: 1000,
      effectiveDate: "2026-11-10",
      reason: "Client ownership",
    });
    const employee = readPeople().employees.find((item) => item.id === "IA-1024")!;
    expect(employee.baseSalary).toBe(33000);
    expect(baseForMonth(employee, "2026-10", readAdmin().increments)).toBe(32000);
    await expect(
      executeAdmin({
        kind: "increment",
        employeeId: "IA-1024",
        amount: 1000,
        effectiveDate: "2026-10-01",
        reason: "Old payroll",
      }),
    ).rejects.toThrow();
  });
});
describe("report and complaint logic", () => {
  it("counts late reports within submitted reports, with missing reports separate", () => {
    const reports = initialAdmin().reports.filter((report) => report.date === "2026-11-09");
    expect(reportCounts(reports)).toEqual({
      submitted: 22,
      late: 3,
      missing: 5,
    });
    expect(reportStatus(reports[6])).toBe("late");
    expect(reportStatus(reports[0])).toBe("submitted");
    expect(reportCounts([])).toEqual({
      submitted: 0,
      late: 0,
      missing: 0,
    });
  });
  it("counts complaint transitions and never exposes internal messages to employees", async () => {
    session();
    const initial = readAdmin();
    expect(complaintCounts(initial.complaints)).toEqual({
      review: 6,
      resolved: 18,
      unsolved: 1,
    });
    const complaint = initial.complaints[0];
    expect(visibleMessages(complaint.messages, "employee")).toHaveLength(2);
    expect(visibleMessages(complaint.messages, "admin")).toHaveLength(3);
    expect(initial.complaints.find((item) => !item.employeeId)?.messages[0].author).toBe("Anonymous");
    setComplaintStatus(complaint.id, { resolution: "resolved", validity: "valid" }, "sadia.karim");
    expect(complaintCounts(readAdmin().complaints)).toEqual({
      review: 5,
      resolved: 19,
      unsolved: 1,
    });
    await executeAdmin({
      kind: "reply",
      id: complaint.id,
      body: "  Technician booked  ",
      internal: true,
    });
    const messages = readAdmin().complaints[0].messages;
    expect(messages.at(-1)).toMatchObject({
      body: "Technician booked",
      author: "Sadia Karim",
      internal: true,
    });
    expect(visibleMessages(messages, "employee")).toHaveLength(2);
  });
});
describe("settings and account reset validation", () => {
  it.each([
    {
      graceMinutes: -1,
    },
    {
      latesPerDeduction: 0,
    },
    {
      salaryDayDivisor: 0,
    },
    {
      pointValue: 0,
    },
    {
      officeEnd: "09:00",
    },
    {
      syncInterval: 2,
    },
  ])("rejects invalid settings: %j", (patch) => {
    expect(
      settingsSchema.safeParse({
        ...initialAdmin().settings,
        ...patch,
      }).success,
    ).toBe(false);
  });
  it("validates written reasons and increment values", () => {
    expect(
      resetSchema.safeParse({
        employeeId: "IA-1024",
        reason: " ",
      }).success,
    ).toBe(false);
    expect(
      resetSchema.safeParse({
        employeeId: "IA-1024",
        reason: "x".repeat(201),
      }).success,
    ).toBe(false);
    expect(
      replySchema.safeParse({
        id: "C-0142",
        body: "",
        internal: false,
      }).success,
    ).toBe(false);
    expect(
      incrementSchema.safeParse({
        employeeId: "IA-1024",
        amount: -100,
        effectiveDate: "2026-11-10",
        reason: "Adjustment",
      }).success,
    ).toBe(false);
  });
  it("logs a reset reason, invalidates backup codes, and completes setup", async () => {
    session();
    await executeAdmin({
      kind: "reset2fa",
      employeeId: "IA-1024",
      reason: "Lost phone; identity verified",
    });
    expect(needsTwoFactorSetup("IA-1024")).toBe(true);
    expect(readAdmin().resets[0]).toMatchObject({
      by: "Sadia Karim",
      reason: "Lost phone; identity verified",
    });
    expect(readAdmin().security.find((item) => item.employeeId === "IA-1024")?.backupCodesLeft).toBe(0);
    finishTwoFactorReset("IA-1024");
    expect(needsTwoFactorSetup("IA-1024")).toBe(false);
    expect(readPeople().employees.find((item) => item.id === "IA-1024")?.twoFactor).toBe("on");
  });
  it("requires setup on a reset employee's next login and denies the admin payload", async () => {
    session();
    await executeAdmin({
      kind: "reset2fa",
      employeeId: "IA-1024",
      reason: "Verified lost device",
    });
    const user = await mockAdapter.auth.login("rahim.uddin", "Ember@Field9");
    expect(user.authStep).toBe("two_factor_setup");
    await expect(mockAdapter.admin.get()).rejects.toThrow("Please sign in again.");
    await mockAdapter.auth.confirmTwoFactor("739184");
    expect(needsTwoFactorSetup("IA-1024")).toBe(false);
  });
});
