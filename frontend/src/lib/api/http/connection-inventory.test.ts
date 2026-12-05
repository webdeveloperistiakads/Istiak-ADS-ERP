import { afterEach, expect, it, vi } from "vitest";
import type { ApiClient } from "../types";
import { httpAdapter as api } from "./http-adapter";
import { setCsrfToken } from "./fetcher";

/** The mapped type makes a newly added ApiClient area/method require a probe here. */
type Probes = { [Area in keyof ApiClient]: { [Method in keyof ApiClient[Area]]: () => Promise<unknown> } };
const range = { from: "2026-11-01", to: "2026-11-10" };
const probes: Probes = {
  auth: {
    me: () => api.auth.me(),
    login: () => api.auth.login("test.user", "Example@Pass8"),
    logout: () => api.auth.logout(),
    changePassword: () => api.auth.changePassword("Example@Pass9"),
    twoFactorSetup: () => api.auth.twoFactorSetup(),
    confirmTwoFactor: () => api.auth.confirmTwoFactor("123456"),
    backupCodes: () => api.auth.backupCodes(),
    finishOnboarding: () => api.auth.finishOnboarding(),
    verifyCode: () => api.auth.verifyCode("123456"),
    requestPasswordReset: () => api.auth.requestPasswordReset("test.user"),
    startAuthenticatorChange: () => api.auth.startAuthenticatorChange("ABCD-EFGH"),
    reauthenticate: () =>
      api.auth.reauthenticate({ currentPassword: "Example@Pass8", code: "123456", purpose: "backup_codes" }),
  },
  admin: {
    get: () => api.admin.get(),
    execute: () => api.admin.execute({ kind: "finalize", month: "2026-10" }),
  },
  work: { get: () => api.work.get(), execute: () => api.work.execute({ kind: "sync" }) },
  me: { get: () => api.me.get(), execute: () => api.me.execute({ kind: "regenerateBackupCodes" }) },
  settings: {
    get: () => api.settings.get(),
    saveStellar: () => api.settings.saveStellar({ account: "rams-01", credential: "secret" }),
  },
  branding: {
    get: () => api.branding.get(),
    uploadLogo: () => api.branding.uploadLogo(new File(["x"], "logo.png", { type: "image/png" })),
    removeLogo: () => api.branding.removeLogo(),
  },
  shell: {
    status: () => api.shell.status(),
    notifications: () => api.shell.notifications(),
    markNotificationsRead: () => api.shell.markNotificationsRead(),
  },
  departments: { list: () => api.departments.list(), save: () => api.departments.save({ name: "Studio" }) },
  roles: {
    list: () => api.roles.list(),
    save: () => api.roles.save({ name: "Designer", departmentId: "dept-1" }),
  },
  dashboard: { get: () => api.dashboard.get() },
  employees: {
    list: () => api.employees.list(),
    get: () => api.employees.get("IA-1024"),
    save: () =>
      api.employees.save({
        id: "IA-1024",
        fullName: "Test User",
        username: "test.user",
        departmentId: "dept-1",
        roleId: "role-1",
        joiningDate: "2026-01-01",
        baseSalary: 10000,
        fingerprintId: "",
        reportsTo: "",
        officeStart: "10:00",
        officeEnd: "19:00",
        workingHours: 8,
        graceMinutes: 10,
        weeklyOff: ["fri"],
        status: "active",
      }),
    usernameAvailable: () => api.employees.usernameAvailable("test.user"),
    setTemporaryPassword: () =>
      api.employees.setTemporaryPassword("IA-1024", {
        temporaryPassword: "Example@Pass9",
        reason: "Handoff",
      }),
  },
  points: { listForEmployee: () => api.points.listForEmployee("IA-1024", "2026-11") },
  attendance: {
    listForEmployee: () => api.attendance.listForEmployee("IA-1024", "2026-11"),
    edit: () => api.attendance.edit("IA-1024", "2026-11-23", { reason: "Correction" }),
    corrections: () => api.attendance.corrections(),
    approveCorrection: () => api.attendance.approveCorrection("cor-1"),
    rejectCorrection: () => api.attendance.rejectCorrection("cor-1", "Not valid"),
    myCorrections: () => api.attendance.myCorrections(),
    requestCorrection: () =>
      api.attendance.requestCorrection({ date: "2026-11-23", field: "login", new_time: "10:00", reason: "Traffic" }),
  },
  fingerprint: {
    employees: () => api.fingerprint.employees(),
    link: () => api.fingerprint.link({ employee_id: "IA-1024", rams_username: "1001" }),
    addToMachine: () => api.fingerprint.addToMachine({ employee_id: "IA-1024" }),
    removeFromMachine: () => api.fingerprint.removeFromMachine({ employee_id: "IA-1024" }),
    unmatched: () => api.fingerprint.unmatched(),
    syncNow: () => api.fingerprint.syncNow(),
    status: () => api.fingerprint.status(),
    machineUsers: () => api.fingerprint.machineUsers(),
    today: () => api.fingerprint.today(),
    importHistory: () => api.fingerprint.importHistory(30),
  },
  salary: { breakdown: () => api.salary.breakdown("IA-1024", "2026-11") },
  calendar: { mine: () => api.calendar.mine("2026-11"), list: () => api.calendar.list("2026-11") },
  tasks: {
    mine: () => api.tasks.mine(),
    create: () => api.tasks.create({ title: "Task", priority: "low", bucket: "today" }),
    reschedule: () => api.tasks.reschedule("task-1", "2026-11-17"),
    setStatus: () => api.tasks.setStatus("task-1", "done"),
    start: () => api.tasks.start("task-1"),
    decline: () => api.tasks.decline("task-1", { reason: "Need discussion", faceToFaceConfirmed: true }),
  },
  leave: {
    mine: () => api.leave.mine(),
    apply: () => api.leave.apply({ ...range, reason: "Leave" }),
    list: () => api.leave.list(),
    decide: () => api.leave.decide("leave-1", { status: "approved" }),
  },
  kpi: {
    candidates: () => api.kpi.candidates(),
    mine: () => api.kpi.mine(),
    decide: () => api.kpi.decide("candidate-1", { status: "approved" }),
  },
  meetings: {
    mine: () => api.meetings.mine(range),
    list: () => api.meetings.list({ ...range, employeeId: "IA-1024" }),
    save: () =>
      api.meetings.save({ date: "2026-11-10", title: "Review", startTime: "11:00", endTime: "11:30" }),
  },
  breaks: {
    mine: () => api.breaks.mine(range),
    active: () => api.breaks.active(),
    start: () => api.breaks.start(),
    stop: () => api.breaks.stop("break-1"),
    listActive: () => api.breaks.listActive(),
    list: () => api.breaks.list(range),
    end: () => api.breaks.end("break-1", { reason: "Reviewed" }),
  },
  complaints: {
    listPublic: () => api.complaints.listPublic(),
    getPublic: () => api.complaints.getPublic("complaint-1"),
    mentionAccounts: () => api.complaints.mentionAccounts(),
    setStatus: () => api.complaints.setStatus("complaint-1", { resolution: "resolved", validity: "valid" }),
  },
  reports: {
    dailyDraft: () => api.reports.dailyDraft("2026-11-10"),
    saveDailyDraft: () =>
      api.reports.saveDailyDraft({ date: "2026-11-10", done: [], upcoming: [], dayNote: "Notes" }),
    submitDaily: () => api.reports.submitDaily("daily-1"),
    generatePeriod: () => api.reports.generatePeriod({ kind: "weekly", from: "2026-11-02" }),
    savePeriodDraft: () =>
      api.reports.savePeriodDraft("period-1", {
        editedSummary: [],
        reviewed: true,
        acknowledgedIncomplete: true,
      }),
    submitPeriod: () => api.reports.submitPeriod("period-1"),
    mine: () => api.reports.mine(),
    list: () => api.reports.list(),
    get: () => api.reports.get("daily-1"),
  },
  productivity: {
    mine: () => api.productivity.mine({ period: "weekly" }),
    details: () => api.productivity.details("IA-1024", { period: "monthly" }),
    leaderboard: () => api.productivity.leaderboard({ period: "all" }),
  },
};

afterEach(() => vi.unstubAllGlobals());

it("every ApiClient method reaches HTTP instead of rejecting with not_connected", async () => {
  setCsrfToken("t");
  const fetch = vi.fn(
    async () => new Response(JSON.stringify({ code: "connection_probe", message: "Probe" }), { status: 418 }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(Object.keys(api).sort()).toEqual(Object.keys(probes).sort());
  for (const area of Object.keys(probes) as (keyof ApiClient)[]) {
    expect(Object.keys(api[area]).sort()).toEqual(Object.keys(probes[area]).sort());
    for (const [method, probe] of Object.entries(probes[area])) {
      fetch.mockClear();
      await expect(probe(), `${area}.${method} must call the real transport`).rejects.toMatchObject({
        code: "connection_probe",
        status: 418,
      });
      expect(fetch, `${area}.${method} made no HTTP request`).toHaveBeenCalledTimes(1);
    }
  }
});
