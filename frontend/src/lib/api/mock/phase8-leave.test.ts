import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaveRequest } from "../phase8-types";
import {
  calendarCell,
  effectiveAttendance,
  expandDates,
  leaveConflict,
  leaveDates,
  monthDates,
  paidLeaveDays,
} from "@/lib/logic/leave";
import { lateRecords, payrollRows } from "@/lib/logic/admin-c";
import type { AttendanceRecord, Employee } from "@/types";
import { readAdmin, workWithHistory, writeAdmin } from "./admin-c-store";
import { mockAdapter as api } from "./mock-adapter";
import { readPhase8 } from "./phase8-store";
import { readPeople } from "./store";
import {
  expectAdminOnly,
  expectEmployeeOnly,
  expectStatus,
  OTHER,
  RAHIM,
  signIn,
  stubSession,
} from "./test-helpers";
import { readWork } from "./work-store";

const employee = {
  id: "E-1",
  weeklyOff: ["fri"],
  joiningDate: "2026-01-10",
  officeStart: "10:00",
} as Pick<Employee, "id" | "weeklyOff" | "joiningDate" | "officeStart">;

function request(patch: Partial<LeaveRequest>): LeaveRequest {
  return {
    id: "L-T",
    employeeId: "E-1",
    from: "2026-11-18",
    to: "2026-11-18",
    reason: "Test",
    type: "paid",
    status: "approved",
    requestedAt: "2026-11-10T05:30:00.000Z",
    ...patch,
  };
}

beforeEach(() => {
  stubSession();
});
afterEach(() => vi.unstubAllGlobals());

describe("leave dates", () => {
  it("expands ranges inclusively, across months and leap days", () => {
    expect(expandDates("2026-11-29", "2026-12-02")).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
    ]);
    expect(expandDates("2028-02-28", "2028-03-01")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(expandDates("2026-12-31", "2027-01-01")).toEqual(["2026-12-31", "2027-01-01"]);
    expect(expandDates("2026-11-10", "2026-11-09")).toEqual([]);
    expect(monthDates("2028-02")).toHaveLength(29);
    expect(monthDates("2026-02")).toHaveLength(28);
  });

  it("keeps weekly off days Off and skips days before joining", () => {
    // 20 Nov 2026 is a Friday.
    expect(leaveDates({ from: "2026-11-19", to: "2026-11-21" }, employee)).toEqual([
      "2026-11-19",
      "2026-11-21",
    ]);
    expect(leaveDates({ from: "2026-01-08", to: "2026-01-11" }, employee)).toEqual([
      "2026-01-10",
      "2026-01-11",
    ]);
  });
});

describe("leave conflicts", () => {
  const base = {
    employee,
    requests: [] as LeaveRequest[],
    attendance: [] as AttendanceRecord[],
    finalizedMonths: [],
  };

  it("rejects a reversed range and a range with no working days", () => {
    expect(leaveConflict({ ...base, input: { from: "2026-11-19", to: "2026-11-18" } })).toBe("range");
    expect(leaveConflict({ ...base, input: { from: "2026-11-20", to: "2026-11-20" } })).toBe("noWorkdays");
  });

  it("blocks overlap with pending or approved requests but not rejected ones", () => {
    const input = { from: "2026-11-18", to: "2026-11-19" };
    for (const status of ["pending", "approved"] as const) {
      expect(leaveConflict({ ...base, input, requests: [request({ status })] })).toBe("overlap");
    }
    expect(leaveConflict({ ...base, input, requests: [request({ status: "rejected" })] })).toBeNull();
    expect(leaveConflict({ ...base, input, requests: [request({ employeeId: "E-2" })] })).toBeNull();
  });

  it("blocks dates with punches and finalized payroll months", () => {
    const input = { from: "2026-11-18", to: "2026-11-18" };
    const punched: AttendanceRecord = {
      employeeId: "E-1",
      date: "2026-11-18",
      checkIn: "09:58",
      status: "on_time",
    };
    expect(leaveConflict({ ...base, input, attendance: [punched] })).toBe("punches");
    expect(
      leaveConflict({ ...base, input, attendance: [{ ...punched, checkIn: undefined, status: "absent" }] }),
    ).toBeNull();
    expect(leaveConflict({ ...base, input, finalizedMonths: ["2026-11"] })).toBe("finalized");
  });
});

describe("PL on the calendar", () => {
  const employees = [employee];

  it("marks only approved requests, on scheduled days only", () => {
    const range = { from: "2026-11-19", to: "2026-11-21" };
    const approved = effectiveAttendance([], [request(range)], employees);
    expect(approved.map((record) => [record.date, record.status, record.leaveRequestId])).toEqual([
      ["2026-11-19", "leave", "L-T"],
      ["2026-11-21", "leave", "L-T"],
    ]);
    for (const status of ["pending", "rejected"] as const) {
      expect(effectiveAttendance([], [request({ ...range, status })], employees)).toEqual([]);
    }
  });

  it("overlays an existing record without changing the raw data", () => {
    const raw: AttendanceRecord[] = [{ employeeId: "E-1", date: "2026-11-18", status: "absent" }];
    const result = effectiveAttendance(raw, [request({})], employees);
    expect(result).toEqual([
      { employeeId: "E-1", date: "2026-11-18", status: "leave", leaveRequestId: "L-T" },
    ]);
    expect(raw[0].status).toBe("absent");
    expect(paidLeaveDays(result, "E-1", "2026-11")).toBe(1);
  });

  it("orders cells: pre-joining, Off, PL, future, then the scanner record", () => {
    const policy = { graceMinutes: 10 };
    const cell = (record: AttendanceRecord | undefined, date: string) =>
      calendarCell(record, date, employee, policy, "2026-11-10");
    const leave: AttendanceRecord = { employeeId: "E-1", date: "2026-11-18", status: "leave" };
    expect(cell(leave, "2026-01-05")).toBe("pre");
    expect(cell({ ...leave, date: "2026-11-20" }, "2026-11-20")).toBe("off");
    expect(cell(leave, "2026-11-18")).toBe("leave");
    expect(cell(undefined, "2026-11-18")).toBe("future");
    expect(cell(undefined, "2026-11-05")).toBe("none");
    expect(cell({ employeeId: "E-1", date: "2026-11-05", status: "absent" }, "2026-11-05")).toBe("absent");
    expect(
      cell({ employeeId: "E-1", date: "2026-11-05", status: "late", checkIn: "10:11" }, "2026-11-05"),
    ).toBe("late");
    expect(
      cell({ employeeId: "E-1", date: "2026-11-05", status: "on_time", checkIn: "10:10" }, "2026-11-05"),
    ).toBe("present");
  });
});

describe("leave API", () => {
  const input = { from: "2026-11-18", to: "2026-11-19", reason: "  Family event  " };

  it("checks access on every method", async () => {
    await expectEmployeeOnly([
      () => api.leave.mine(),
      () => api.leave.apply(input),
      () => api.calendar.mine("2026-11"),
    ]);
    await expectAdminOnly([
      () => api.leave.list(),
      () => api.leave.decide("L-0005", { status: "approved" }),
      () => api.calendar.list("2026-11"),
    ]);
  });

  it("returns only the caller's own requests and calendar", async () => {
    await signIn("employee");
    const mine = await api.leave.mine();
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((item) => item.employeeId === RAHIM)).toBe(true);
    const calendar = await api.calendar.mine("2026-11");
    expect(calendar.records.every((record) => record.employeeId === RAHIM)).toBe(true);
    expect(calendar.leave.every((item) => item.employeeId === RAHIM && item.status === "approved")).toBe(
      true,
    );
    await expectStatus(() => api.calendar.mine("2026-13"), 422);
  });

  it("applies with a trimmed reason, derives the owner and notifies the admin", async () => {
    await signIn("employee");
    const spoofed = { ...input, employeeId: OTHER, status: "approved" } as typeof input;
    const created = await api.leave.apply(spoofed);
    expect(created).toMatchObject({
      employeeId: RAHIM,
      status: "pending",
      reason: "Family event",
      type: "paid",
    });
    expect(created.requestedAt).toBe("2026-11-10T05:30:00.000Z");
    await expectStatus(() => api.leave.apply(input), 409);
    await expectStatus(() => api.leave.apply({ ...input, reason: "  " }), 422);
    await expectStatus(
      () => api.leave.apply({ from: "2026-11-09", to: "2026-11-09", reason: "Punched day" }),
      422,
    );
    await signIn("admin");
    const notifications = await api.shell.notifications();
    expect(notifications.filter((item) => item.id === `leave-request:${created.id}`)).toHaveLength(1);
  });

  it("pending and rejected leave never reach the calendar; approved leave shows as PL", async () => {
    await signIn("employee");
    const first = await api.leave.apply(input);
    const second = await api.leave.apply({ from: "2026-11-24", to: "2026-11-24", reason: "Second" });
    const leaveDays = () =>
      workWithHistory()
        .attendance.filter((record) => record.employeeId === RAHIM && record.status === "leave")
        .map((record) => record.date);
    expect(leaveDays()).toEqual(["2026-11-08"]);

    await signIn("admin");
    await expectStatus(() => api.leave.decide(second.id, { status: "rejected" }), 422);
    await api.leave.decide(second.id, { status: "rejected", reason: "Launch day" });
    const approved = await api.leave.decide(first.id, { status: "approved" });
    expect(approved).toMatchObject({ status: "approved", decidedBy: "sadia.karim" });
    expect(leaveDays().sort()).toEqual(["2026-11-08", "2026-11-18", "2026-11-19"]);
    const page = await api.calendar.list("2026-11", { search: "rahim" });
    expect(page.items[0].records.filter((record) => record.status === "leave")).toHaveLength(3);
    expect(readWork().attendance.some((record) => record.date === "2026-11-18")).toBe(false);

    await signIn("employee");
    const calendar = await api.calendar.mine("2026-11");
    expect(calendar.records.filter((record) => record.status === "leave")).toHaveLength(3);
    expect(calendar.leave.map((item) => item.id).sort()).toEqual(["L-0003", first.id].sort());
    // A rejected range may be applied for again.
    await expect(
      api.leave.apply({ from: "2026-11-24", to: "2026-11-24", reason: "Again" }),
    ).resolves.toBeDefined();
  });

  it("decides once: retries return the saved result and notify the employee once", async () => {
    await signIn("admin");
    const first = await api.leave.decide("L-0006", { status: "approved" });
    const retry = await api.leave.decide("L-0006", { status: "approved" });
    expect(retry).toEqual(first);
    await expectStatus(
      () => api.leave.decide("L-0006", { status: "rejected", reason: "Changed my mind" }),
      409,
    );
    await expectStatus(() => api.leave.decide("L-9999", { status: "approved" }), 404);
    const notices = readPhase8().notices.filter((notice) => notice.id === "leave-decision:L-0006");
    expect(notices).toHaveLength(1);
    expect(notices[0].to).toBe("IA-1015");
  });

  it("refuses leave in a finalized payroll month", async () => {
    const admin = readAdmin();
    admin.finalized.push({
      month: "2026-11",
      rows: [],
      policy: { ...admin.settings },
      points: [],
      attendance: [],
    });
    writeAdmin(admin);
    await signIn("employee");
    await expectStatus(() => api.leave.apply(input), 409);
  });
});

describe("leave effects", () => {
  it("keeps full salary: PL is neither a late day nor a deduction", async () => {
    const people = readPeople().employees;
    const rahim = people.find((item) => item.id === RAHIM)!;
    const before = payrollRows(people, workWithHistory(), readAdmin(), "2026-11").find(
      (row) => row.employeeId === RAHIM,
    )!;
    expect(before.paidLeaveDays).toBe(1);

    await signIn("employee");
    const created = await api.leave.apply({ from: "2026-11-18", to: "2026-11-19", reason: "Family event" });
    await signIn("admin");
    await api.leave.decide(created.id, { status: "approved" });

    const work = workWithHistory();
    const after = payrollRows(people, work, readAdmin(), "2026-11").find((row) => row.employeeId === RAHIM)!;
    expect(after.paidLeaveDays).toBe(3);
    expect(after.net).toBe(before.net);
    expect(after.lateDays).toBe(before.lateDays);
    const lates = lateRecords(work.attendance, rahim, "2026-11", readAdmin().settings);
    expect(lates.some((record) => record.status === "leave")).toBe(false);
  });

  it("lists all 27 employees by name in the admin calendar, 10 per page", async () => {
    await signIn("admin");
    const first = await api.calendar.list("2026-11");
    expect(first).toMatchObject({ total: 27, page: 1, pageSize: 10 });
    const names = first.items[0].employees.map((item) => item.fullName);
    expect(names).toHaveLength(10);
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
    const last = await api.calendar.list("2026-11", { page: 3 });
    expect(last.items[0].employees).toHaveLength(7);
    const ids = last.items[0].employees.map((item) => item.id);
    expect(last.items[0].records.every((record) => ids.includes(record.employeeId))).toBe(true);
    expect("baseSalary" in first.items[0].employees[0]).toBe(false);

    // A month with no history still names everyone.
    const empty = await api.calendar.list("2026-08", { departmentId: "web-development" });
    expect(empty.total).toBe(4);
    expect(empty.items[0].employees).toHaveLength(4);
    expect(empty.items[0].records).toEqual([]);
  });
});
