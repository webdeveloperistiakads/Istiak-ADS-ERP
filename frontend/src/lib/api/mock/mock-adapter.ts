import { attendanceSeries, dashboardComparisons } from "@/lib/logic/dashboard";
import {
  attemptsLeft,
  currentLockState,
  initialLockState,
  isLocked,
  type LockState,
  minutesUntilUnlock,
  registerFailure,
} from "@/lib/auth/lockout";
import { mockCheckOtp } from "@/lib/auth/otp";
import { isPasswordValid } from "@/lib/auth/password-rules";
import { sumPoints } from "@/lib/payroll";
import { MOCK_MONTH, todayDate } from "@/lib/clock";
import type { AppNotification, AttendanceCorrection, AuthStep, SessionUser } from "@/types";
import { ApiError, type ApiClient } from "../types";
import type { Branding } from "../admin-c-types";
import { logoFileProblem } from "@/lib/branding/logo-rules";
import { backupCodes, twoFactorSetup } from "./data/auth";
import { acceptsBackupCode, codeExpiry, issueSetupCodes, regenerateCodes } from "./backup-code-store";
import { demoOtp, findDemoAccount, type DemoAccount } from "./data/demo-accounts";
import { notifications, shellStatus } from "./data/shell";
import { readPeople, writePeople } from "./store";
import { dashboardData } from "./data/dashboard";
import { employeeSchema, departmentSchema, roleSchema } from "@/lib/schemas/people";
import { isUsernameAvailable } from "@/lib/employees";
import { t } from "@/lib/i18n";
import { readWork, executeWork, writeWork } from "./work-store";
import { operationalEvents, queueAutomaticEvent } from "@/lib/logic/kpi";
import {
  readAdmin,
  writeAdmin,
  executeAdmin,
  workWithHistory,
  withBackupCounts,
  needsTwoFactorSetup,
  finishTwoFactorReset,
  openComplaintCount,
  sessionEmployees,
} from "./admin-c-store";
import { payrollRows, lateRecords } from "@/lib/logic/admin-c";
import { applyReadState, readIdsAfterMarkAll } from "@/lib/logic/shell";
import { executeMy, readMyData, readNotificationIds, writeNotificationIds } from "./me-store";
import { createOwnTask, rescheduleOwnTask, setOwnTaskStatus } from "./task-store";
import { listKpiCandidates, decideKpiCandidate } from "./kpi-store";
import { applyForLeave, decideLeave, listLeave } from "./leave-store";
import { listMeetings, saveMeeting } from "./meeting-store";
import { dailyDraft, getReport, listReports, saveDailyDraft, submitDaily } from "./report-store";
import { generatePeriod, savePeriodDraft, submitPeriod } from "./period-report-store";
import { productivityDetails, productivityLeaderboard } from "./productivity-store";
import {
  getPublicComplaint,
  listPublicComplaints,
  mentionDirectory,
  setComplaintStatus,
} from "./complaint-store";
import { activeBreak, endBreak, listActiveBreaks, listBreaks, startBreak, stopBreak } from "./break-store";
import { noticesFor, readPhase8 } from "./phase8-store";
import { approvedLeaveInMonth } from "@/lib/logic/leave";
import { toPublicEmployee } from "@/lib/logic/me";
import { formatShortDate } from "@/lib/format";
import type { Notice } from "../phase8-types";

/**
 * MOCK ADAPTER — NOT REAL AUTHENTICATION.
 * Nothing here is a security boundary. The demo accounts in
 * `data/demo-accounts.ts` are the only logins; each has one fixed password:
 *   sadia.karim    → admin panel
 *   rahim.uddin    → employee panel
 *   ayesha.siddika → employee, first-login flow
 * Mock checks:
 *   unknown username or wrong password → "Incorrect username or password"
 *   2FA code → the fixed demo OTP, or one of the account's eight backup codes (reusable)
 *   2FA setup → only the demo OTP confirms a new authenticator, never a backup code
 *   5 wrong attempts → locked for 15 minutes
 * Only the username and the sign-in step are kept (sessionStorage), so a reload
 * stays signed in. No password, code or token is ever stored.
 */
const SESSION_KEY = "ia.mock.session";

interface MockSession {
  username: string;
  step: AuthStep;
  /** Wrong 2FA codes for this sign-in. */
  lock: LockState;
  /** Set while "Change authenticator" runs: the new codes shown once at the end. */
  changeCodes?: string[];
}

// Wrong passwords are counted before a session exists, so they live in memory.
let loginLock: LockState = initialLockState;

function delay<T>(value: T, ms = 120): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
}

function fail(error: ApiError, ms = 120): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(error), ms));
}

function readSession(): MockSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as MockSession) : null;
  } catch {
    return null;
  }
}

function writeSession(session: MockSession | null) {
  if (session) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else window.sessionStorage.removeItem(SESSION_KEY);
}

function toUser(account: DemoAccount, step: AuthStep): SessionUser {
  if (account.role === "admin") {
    return {
      username: account.username,
      role: "admin",
      fullName: "Sadia Karim",
      subtitle: "Admin · HR & Operations",
      avatarTone: "sky",
      firstLogin: false,
      authStep: step,
      ...(step === "done" ? codeExpiry(accountKey(account)) : {}),
    };
  }
  // Keep mock sign-in identities stable even when their username is edited.
  const store = readPeople();
  const employee = store.employees.find((item) => item.id === account.employeeId)!;
  const role = store.roles.find((item) => item.id === employee.roleId)!.name;
  const department = store.departments.find((item) => item.id === employee.departmentId)!.name;
  return {
    username: employee.username,
    role: "employee",
    fullName: employee.fullName,
    subtitle: `${role} · ${department}`,
    avatarTone: employee.avatarTone,
    employeeId: employee.id,
    firstLogin: step === "new_password",
    authStep: step,
  };
}

function currentUser(): SessionUser | null {
  const session = readSession();
  const account = session ? findDemoAccount(session.username) : undefined;
  return session && account ? toUser(account, session.step) : null;
}

/**
 * Company-wide data (everyone's salary, points, attendance) is refused while an
 * employee is signed in. The employee panel uses `me` instead.
 */
function adminData<T>(read: () => Promise<T>): Promise<T> {
  const user = currentUser();
  if (!user || user.authStep !== "done") return fail(unauthenticated());
  if (user.role !== "admin") return fail(forbidden());
  return read();
}

/** Per-person records: an employee may read only their own. */
function ownOrAdminData<T>(employeeId: string, read: () => Promise<T>): Promise<T> {
  const user = currentUser();
  if (!user || user.authStep !== "done") return fail(unauthenticated());
  // Another person's ID looks exactly like a missing one, so IDs cannot be probed.
  const blocked = user.role === "employee" && user.employeeId !== employeeId;
  return blocked ? fail(notFound()) : read();
}

const CALENDAR_PAGE_SIZE = 10;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function validMonth(month: string): string {
  if (!monthPattern.test(month)) throw new ApiError(t("work.invalid"), 422, "validation");
  return month;
}

/** The Dhaka calendar date of an instant, shown as "Today" or "Mon 9 Nov". */
function noticeWhen(notice: Notice): string {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(notice.at));
  return date === todayDate() ? t("common.today") : formatShortDate(date);
}

/** Notifications for the signed-in person, before read state is applied. */
function currentNotifications(): AppNotification[] {
  const user = currentUser();
  const recipient = { employeeId: user?.employeeId, admin: user?.role === "admin" };
  const workflowNotices = noticesFor(readPhase8(), recipient).map((notice) => ({
    id: notice.id,
    title: notice.title,
    body: notice.body,
    when: noticeWhen(notice),
    read: false,
  }));
  const pointAlerts = readAdmin().settings.notifications.points
    ? readWork().points.filter((point) => point.notify && point.employeeId === user?.employeeId)
    : [];
  return [
    ...workflowNotices,
    ...(readWork().kpiCandidates ?? [])
      .filter(
        (candidate) =>
          candidate.employeeId === user?.employeeId &&
          candidate.status !== "pending" &&
          candidate.decidedBy &&
          candidate.decidedBy !== "legacy-migration",
      )
      .map((candidate) => ({
        id: `kpi-decision:${candidate.id}`,
        title: t(
          candidate.status === "approved"
            ? "phase8.kpi.approvedNotification"
            : "phase8.kpi.rejectedNotification",
        ),
        body: candidate.reason + (candidate.decisionReason ? " · " + candidate.decisionReason : ""),
        when: candidate.decidedAt ?? candidate.eventDate,
        read: false,
      })),
    ...pointAlerts.map((point) => ({
      id: point.id,
      title: t("shell.pointAlert", {
        points: point.points > 0 ? `+${point.points}` : String(point.points),
      }),
      body: point.reason,
      when: point.date,
      read: false,
    })),
    ...notifications[user?.role ?? "employee"],
  ];
}

/** Runs one sign-in step: checks the session is at `step`, then moves it to `next`. */
function advance(step: AuthStep, next: AuthStep): Promise<SessionUser> {
  const session = readSession();
  if (session?.step !== step) return fail(unauthenticated());
  const account = findDemoAccount(session.username);
  if (!account) return fail(unauthenticated());
  const updated: MockSession = { ...session, step: next, lock: initialLockState };
  writeSession(updated);
  return delay(toUser(account, updated.step));
}

const unauthenticated = () => new ApiError(t("api.unauthenticated"), 401, "unauthenticated");
const forbidden = () => new ApiError(t("api.forbidden"), 403, "forbidden");
const notFound = () => new ApiError(t("api.notFound"), 404, "not_found");

async function employeeData<T>(action: (employeeId: string) => T | Promise<T>): Promise<T> {
  const user = currentUser();
  if (!user || user.authStep !== "done") throw unauthenticated();
  if (user.role !== "employee" || !user.employeeId) throw forbidden();
  const employee = readPeople().employees.find((item) => item.id === user.employeeId);
  if (!employee) throw unauthenticated();
  return structuredClone(await action(user.employeeId));
}

const lockedError = (lock: LockState) =>
  new ApiError(t("api.locked"), 423, "locked", {
    lockedMinutes: minutesUntilUnlock(lock, Date.now()),
  });

/** Records a wrong attempt and returns the error to show. */
function wrongAttempt(lock: LockState, code: "invalid_code" | "invalid_credentials") {
  const next = registerFailure(lock, Date.now());
  const error = isLocked(next, Date.now())
    ? lockedError(next)
    : new ApiError(t("api.invalidCredentials"), 422, code, { attemptsLeft: attemptsLeft(next) });
  return { next, error };
}

/** Backup-code state is kept per account: the employee ID, or the admin's username. */
function accountKey(account: DemoAccount): string {
  return account.employeeId ?? account.username;
}

/** Every-login verify: the demo OTP, or a code of the current backup set. */
function isValidSecondFactor(account: DemoAccount, code: string): boolean {
  return mockCheckOtp(code, demoOtp) || acceptsBackupCode(accountKey(account), code);
}

const LOGO_KEY = "istiak-mock-logo";

/** Mock branding: the logo lives in this tab's sessionStorage, like the rest of the mock data. */
function readMockBranding(): Branding {
  let logoUrl: string | null = null;
  try {
    logoUrl = typeof window === "undefined" ? null : window.sessionStorage.getItem(LOGO_KEY);
  } catch {
    logoUrl = null;
  }
  return { companyName: readAdmin().settings.name, logoUrl };
}

function writeMockLogo(dataUrl: string | null): Branding {
  try {
    if (dataUrl) window.sessionStorage.setItem(LOGO_KEY, dataUrl);
    else window.sessionStorage.removeItem(LOGO_KEY);
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
  return readMockBranding();
}

function fileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const mockAdapter: ApiClient = {
  leave: {
    mine: () => employeeData((id) => listLeave({ employeeId: id })),
    apply: (input) => employeeData((id) => applyForLeave(id, input)),
    list: (query) => adminData(async () => listLeave(query)),
    decide: (id, input) => adminData(async () => decideLeave(id, input, currentUser()!.username)),
  },
  meetings: {
    mine: (range) => employeeData((id) => listMeetings(id, range)),
    save: (input) => employeeData((id) => saveMeeting(id, input)),
    list: (query) =>
      adminData(async () => {
        const known = readPeople().employees.some((employee) => employee.id === query.employeeId);
        if (!known) throw notFound();
        return structuredClone(listMeetings(query.employeeId, query));
      }),
  },
  complaints: {
    listPublic: (query) => employeeData((id) => listPublicComplaints(id, query)),
    getPublic: (complaintId) => employeeData((id) => getPublicComplaint(id, complaintId)),
    mentionAccounts: () => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      return delay(mentionDirectory());
    },
    setStatus: (id, input) => adminData(async () => setComplaintStatus(id, input, currentUser()!.username)),
  },
  reports: {
    generatePeriod: (input) => employeeData((id) => generatePeriod(id, input)),
    savePeriodDraft: (reportId, input) => employeeData((id) => savePeriodDraft(id, reportId, input)),
    submitPeriod: (reportId) => employeeData((id) => submitPeriod(id, reportId)),
    dailyDraft: (date) => employeeData((id) => dailyDraft(id, date)),
    saveDailyDraft: (input) => employeeData((id) => saveDailyDraft(id, input)),
    submitDaily: (reportId) => employeeData((id) => submitDaily(id, reportId)),
    mine: (query) => employeeData((id) => listReports(query, { ownerId: id, submittedOnly: false })),
    list: (query) => adminData(async () => listReports(query, { submittedOnly: true })),
    get: (reportId) => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      try {
        return delay(getReport(reportId, { employeeId: user.employeeId, admin: user.role === "admin" }));
      } catch (error) {
        return fail(error as ApiError);
      }
    },
  },
  productivity: {
    mine: (query) => employeeData((id) => productivityDetails(id, query)),
    details: (id, query) => adminData(async () => productivityDetails(id, query)),
    leaderboard: (query) => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      try {
        return delay(productivityLeaderboard(query));
      } catch (error) {
        return fail(error as ApiError);
      }
    },
  },
  breaks: {
    mine: (range) => employeeData((id) => listBreaks(range, id)),
    active: () => employeeData((id) => activeBreak(id)),
    start: () => employeeData((id) => startBreak(id)),
    stop: (breakId) => employeeData((id) => stopBreak(id, breakId)),
    listActive: () => adminData(async () => structuredClone(listActiveBreaks())),
    list: (range) => adminData(async () => structuredClone(listBreaks(range))),
    end: (breakId, input) => adminData(async () => endBreak(breakId, input, currentUser()!.username)),
  },
  calendar: {
    mine: (month) =>
      employeeData((id) => {
        validMonth(month);
        const employee = readPeople().employees.find((item) => item.id === id);
        return {
          month,
          records: workWithHistory().attendance.filter(
            (record) => record.employeeId === id && record.date.startsWith(month),
          ),
          leave: approvedLeaveInMonth(listLeave({ employeeId: id }), month),
          availableFrom: employee?.joiningDate,
        };
      }),
    list: (month, query = {}) =>
      adminData(async () => {
        validMonth(month);
        const search = query.search?.trim().toLowerCase() ?? "";
        const matching = readPeople()
          .employees.filter((employee) => !query.departmentId || employee.departmentId === query.departmentId)
          .filter((employee) => !search || employee.fullName.toLowerCase().includes(search))
          .sort((a, b) => a.fullName.localeCompare(b.fullName));
        const pages = Math.max(1, Math.ceil(matching.length / CALENDAR_PAGE_SIZE));
        const page = Math.min(Math.max(1, Math.floor(query.page ?? 1)), pages);
        const shown = matching.slice((page - 1) * CALENDAR_PAGE_SIZE, page * CALENDAR_PAGE_SIZE);
        const ids = shown.map((employee) => employee.id);
        const item = {
          month,
          // Schedule fields are needed to draw Off and pre-joining days; salary is never included.
          employees: shown.map((employee) => ({
            ...toPublicEmployee(employee),
            weeklyOff: employee.weeklyOff,
            joiningDate: employee.joiningDate,
            officeStart: employee.officeStart,
          })),
          records: workWithHistory().attendance.filter(
            (record) => ids.includes(record.employeeId) && record.date.startsWith(month),
          ),
          leave: approvedLeaveInMonth(listLeave(), month).filter((request) =>
            ids.includes(request.employeeId),
          ),
        };
        return structuredClone({ items: [item], total: matching.length, page, pageSize: CALENDAR_PAGE_SIZE });
      }),
  },
  kpi: {
    candidates: (query) => adminData(async () => listKpiCandidates(query)),
    mine: (query) => employeeData((id) => listKpiCandidates({ month: query?.month, employeeId: id })),
    decide: (id, input) => adminData(async () => decideKpiCandidate(id, input, currentUser()!.username)),
  },
  tasks: {
    mine: () => employeeData((id) => readWork().tasks.filter((task) => task.employeeId === id)),
    create: (input) => employeeData((id) => createOwnTask(id, input)),
    reschedule: (taskId, due) => employeeData((id) => rescheduleOwnTask(id, taskId, due)),
    setStatus: (taskId, status) => employeeData((id) => setOwnTaskStatus(id, taskId, status)),
    start: (taskId) =>
      employeeData(() => {
        const found = readWork().tasks.find((t) => t.id === taskId);
        if (!found) throw new Error("Task not found");
        found.status = "in_progress";
        found.startedAt = new Date().toISOString();
        return found;
      }),
    decline: (taskId, input) =>
      employeeData(() => {
        const found = readWork().tasks.find((t) => t.id === taskId);
        if (!found) throw new Error("Task not found");
        found.status = "declined";
        found.declineReason = input.reason;
        found.faceToFaceConfirmed = input.faceToFaceConfirmed;
        return found;
      }),
  },
  admin: {
    get: () => adminData(() => delay(withBackupCounts(readAdmin()))),
    execute: (command) =>
      adminData(async () =>
        withBackupCounts(await executeAdmin(command, currentUser()?.fullName ?? "Sadia Karim")),
      ),
  },
  work: {
    get: () => adminData(() => delay(workWithHistory())),
    execute: (command) =>
      adminData(async () => {
        const actor = currentUser()!;
        if (command.kind === "manual" && readAdmin().finalized.some((month) => month.month === MOCK_MONTH)) {
          throw new ApiError(t("work.payrollFinalized"), 409, "conflict");
        }
        const data = await executeWork(command, {
          username: actor.username,
          fullName: actor.fullName,
        });
        if (command.kind === "sync") {
          const employees = readPeople().employees;
          // Paid Leave days must not produce attendance or missing-report events.
          const effective = { ...data, attendance: workWithHistory(data).attendance };
          const submitted = readPhase8().dailyReports.filter((report) => report.status === "submitted");
          for (const event of operationalEvents(effective, employees, submitted)) {
            queueAutomaticEvent(data, event, employees);
          }
          writeWork(data);
        }
        return workWithHistory(data);
      }),
  },
  me: {
    get: () => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      if (user.role !== "employee" || !user.employeeId) return fail(forbidden());
      const data = readMyData(user.employeeId);
      return data ? delay(data) : fail(unauthenticated());
    },
    execute: (command) => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      if (user.role !== "employee" || !user.employeeId) return fail(forbidden());
      return executeMy(user.employeeId, user.username, command);
    },
  },
  auth: {
    me: () => delay(currentUser()),

    login: (username, password) => {
      const name = username.trim().toLowerCase();
      if (!name || !password) {
        return fail(new ApiError(t("api.usernameAndPasswordRequired"), 422, "validation"));
      }
      loginLock = currentLockState(loginLock, Date.now());
      if (isLocked(loginLock, Date.now())) return fail(lockedError(loginLock));
      const account = findDemoAccount(name);
      if (!account || account.password !== password) {
        const { next, error } = wrongAttempt(loginLock, "invalid_credentials");
        loginLock = next;
        return fail(error);
      }
      loginLock = initialLockState;
      const session: MockSession = {
        username: account.username,
        step:
          account.role === "first_login"
            ? "new_password"
            : account.employeeId && needsTwoFactorSetup(account.employeeId)
              ? "two_factor_setup"
              : "verify",
        lock: initialLockState,
      };
      writeSession(session);
      return delay(toUser(account, session.step));
    },

    logout: () => {
      writeSession(null);
      return delay(undefined);
    },

    changePassword: (newPassword) =>
      isPasswordValid(newPassword)
        ? advance("new_password", "two_factor_setup")
        : fail(new ApiError(t("api.passwordRules"), 422, "validation")),

    twoFactorSetup: () =>
      readSession()?.step === "two_factor_setup" ? delay(twoFactorSetup) : fail(unauthenticated()),

    confirmTwoFactor: (code) => {
      // Only the authenticator's own code proves the new setup; a backup code never does.
      if (!mockCheckOtp(code, demoOtp)) return fail(new ApiError(t("api.codeMismatch"), 422, "invalid_code"));
      const session = readSession();
      const account = session ? findDemoAccount(session.username) : undefined;
      if (session?.step !== "two_factor_setup" || !account) return fail(unauthenticated());
      if (session.changeCodes) {
        // Change authenticator: eight new random codes; the old set stops working now.
        const codes = regenerateCodes(accountKey(account));
        writeSession({ ...session, step: "backup_codes", lock: initialLockState, changeCodes: codes });
        return delay(toUser(account, "backup_codes"));
      }
      if (account.employeeId) finishTwoFactorReset(account.employeeId);
      // A fresh set of eight codes replaces whatever the account had before.
      issueSetupCodes(accountKey(account));
      return advance("two_factor_setup", "backup_codes");
    },

    backupCodes: () => {
      const session = readSession();
      if (session?.step !== "backup_codes") return fail(unauthenticated());
      return delay(session.changeCodes?.length ? [...session.changeCodes] : backupCodes);
    },

    finishOnboarding: () => {
      const session = readSession();
      if (session?.step === "backup_codes" && session.changeCodes) {
        writeSession({ ...session, changeCodes: undefined });
      }
      return advance("backup_codes", "done");
    },

    startAuthenticatorChange: (rawCode) => {
      const session = readSession();
      const account = session ? findDemoAccount(session.username) : undefined;
      if (session?.step !== "done" || !account) return fail(unauthenticated());
      const code = rawCode.trim().toUpperCase();
      if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
        return fail(new ApiError(t("auth.change.codeShape"), 422, "validation"));
      }
      const lock = currentLockState(session.lock, Date.now());
      if (isLocked(lock, Date.now())) return fail(lockedError(lock));
      // Same as the server: the code is not consumed; the old authenticator stays live.
      if (!acceptsBackupCode(accountKey(account), code)) {
        const { next, error } = wrongAttempt(lock, "invalid_code");
        writeSession({ ...session, lock: next });
        return fail(error);
      }
      writeSession({ ...session, step: "two_factor_setup", lock: initialLockState, changeCodes: [] });
      return delay(undefined);
    },

    verifyCode: (code) => {
      const session = readSession();
      if (session?.step !== "verify") return fail(unauthenticated());
      const lock = currentLockState(session.lock, Date.now());
      if (isLocked(lock, Date.now())) return fail(lockedError(lock));
      const account = findDemoAccount(session.username);
      const valid = Boolean(account) && isValidSecondFactor(account!, code);
      if (!valid) {
        const { next, error } = wrongAttempt(lock, "invalid_code");
        writeSession({ ...session, lock: next });
        return fail(error);
      }
      return advance("verify", "done");
    },

    requestPasswordReset: (username) =>
      username.trim()
        ? delay(undefined, 400)
        : fail(new ApiError(t("api.usernameRequired"), 422, "validation")),

    reauthenticate: ({ currentPassword, code }) => {
      // Same checks as the server: the signed-in password, then the demo OTP or a backup code.
      const session = readSession();
      const account = session ? findDemoAccount(session.username) : undefined;
      if (session?.step !== "done" || !account) return fail(unauthenticated());
      const lock = currentLockState(session.lock, Date.now());
      if (isLocked(lock, Date.now())) return fail(lockedError(lock));
      const passwordOk = account.password === currentPassword;
      if (!passwordOk || !isValidSecondFactor(account, (code ?? "").trim().toUpperCase())) {
        const { next, error } = wrongAttempt(lock, passwordOk ? "invalid_code" : "invalid_credentials");
        writeSession({ ...session, lock: next });
        return fail(error);
      }
      writeSession({ ...session, lock: initialLockState });
      return delay(undefined);
    },
  },
  settings: {
    get: () =>
      adminData(() => {
        const {
          name,
          timezone,
          currency,
          officeStart,
          officeEnd,
          pointValue,
          latesPerDeduction,
          salaryDayDivisor,
          graceMinutes,
        } = readAdmin().settings;
        return delay({
          name,
          timezone,
          currency,
          officeStart,
          officeEnd,
          pointValue,
          latesPerDeduction,
          salaryDayDivisor,
          graceMinutes,
        });
      }),
    saveStellar: ({ account, credential }) =>
      adminData(async () => {
        if (!account.trim() || !credential) {
          throw new ApiError(t("adminC.stellarRequired"), 422, "validation");
        }
        const data = readAdmin();
        data.stellar = { ...data.stellar, account: account.trim(), credentialSet: true };
        writeAdmin(data); // the credential itself is never stored, as on the server
        return delay(undefined);
      }),
  },
  branding: {
    get: () => delay(readMockBranding()),
    uploadLogo: (file) =>
      adminData(async () => {
        const problem = await logoFileProblem(file);
        if (problem) throw new ApiError(problem, 422, "validation");
        return delay(writeMockLogo(await fileDataUrl(file)));
      }),
    removeLogo: () => adminData(async () => delay(writeMockLogo(null))),
  },
  shell: {
    status: () =>
      adminData(() =>
        delay({
          ...shellStatus,
          lastSync: readWork().lastSync,
          openComplaints: openComplaintCount(),
        }),
      ),
    notifications: () => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      return delay(applyReadState(currentNotifications(), readNotificationIds(user.username)));
    },
    markNotificationsRead: () => {
      const user = currentUser();
      if (!user || user.authStep !== "done") return fail(unauthenticated());
      const items = currentNotifications();
      const readIds = readIdsAfterMarkAll(items, readNotificationIds(user.username));
      writeNotificationIds(user.username, readIds);
      return delay(applyReadState(items, readIds));
    },
  },
  departments: {
    list: () => adminData(() => delay(readPeople().departments)),
    save: (input) =>
      adminData(async () => {
        const value = departmentSchema.parse(input);
        const store = readPeople();
        const duplicate = store.departments.some(
          (d) => d.id !== input.id && d.name.toLowerCase() === value.name.toLowerCase(),
        );
        if (duplicate) {
          throw new ApiError(t("people.duplicate"), 422, "validation");
        }
        const existing = store.departments.find((d) => d.id === input.id);
        if (input.id && !existing) {
          throw new ApiError(t("people.invalidReference"), 422, "validation");
        }
        const saved = { ...existing, id: existing?.id ?? crypto.randomUUID(), ...value };
        store.departments = existing
          ? store.departments.map((d) => (d.id === saved.id ? saved : d))
          : [...store.departments, saved];
        writePeople(store);
        return delay(saved);
      }),
  },
  roles: {
    list: () => adminData(() => delay(readPeople().roles)),
    save: (input) =>
      adminData(async () => {
        const value = roleSchema.parse(input);
        const store = readPeople();
        if (!store.departments.some((d) => d.id === value.departmentId)) {
          throw new ApiError(t("people.invalidReference"), 422, "validation");
        }
        const duplicate = store.roles.some(
          (r) => r.id !== input.id && r.name.toLowerCase() === value.name.toLowerCase(),
        );
        if (duplicate) {
          throw new ApiError(t("people.duplicate"), 422, "validation");
        }
        const existing = store.roles.find((r) => r.id === input.id);
        if (input.id && !existing) {
          throw new ApiError(t("people.invalidReference"), 422, "validation");
        }
        const saved = { id: existing?.id ?? crypto.randomUUID(), ...value };
        store.roles = existing
          ? store.roles.map((r) => (r.id === saved.id ? saved : r))
          : [...store.roles, saved];
        writePeople(store);
        return delay(saved);
      }),
  },
  dashboard: {
    get: () =>
      adminData(() => {
        const result = dashboardData(sessionEmployees());
        const work = workWithHistory();
        const points = work.points;
        const policy = readAdmin().settings;
        const people = readPeople().employees;
        result.attendance = attendanceSeries(work.attendance, people, policy, todayDate(), 30);
        Object.assign(result, dashboardComparisons(work, people, policy, todayDate()));
        result.summaries = readPeople().employees.map((employee) => {
          const totals = sumPoints(
            points.filter((p) => p.employeeId === employee.id && p.date.startsWith(MOCK_MONTH)),
          );
          const lateDays = lateRecords(work.attendance, employee, MOCK_MONTH, readAdmin().settings).length;
          return {
            employeeId: employee.id,
            month: MOCK_MONTH,
            pointsEarned: totals.earned,
            pointsDeducted: totals.deducted,
            lateDays,
          };
        });
        result.complaints = result.complaints.map((item) => ({
          ...item,
          status:
            readAdmin().complaints.find((complaint) => complaint.title === t(item.title))?.resolution ??
            item.status,
        }));
        return delay(result);
      }),
  },
  employees: {
    list: () => adminData(() => delay(sessionEmployees())),
    get: (id) => adminData(() => delay(sessionEmployees().find((item) => item.id === id) ?? null)),
    usernameAvailable: (username, excludeId) =>
      adminData(() => delay(isUsernameAvailable(username, readPeople().employees, excludeId))),
    save: (input, editingId) =>
      adminData(async () => {
        const value = employeeSchema.parse(input); // strips credentials and unknown fields
        const store = readPeople();
        const existing = store.employees.find((e) => e.id === editingId);
        if (editingId && (!existing || value.id !== editingId)) {
          throw new ApiError(t("people.missing"), 422, "validation");
        }
        const duplicateUsername = !isUsernameAvailable(value.username, store.employees, editingId);
        const duplicateId = store.employees.some((e) => e.id === value.id && e.id !== editingId);
        if (duplicateId || duplicateUsername) {
          throw new ApiError(t("people.duplicate"), 422, "validation");
        }
        const validDept = store.departments.some((d) => d.id === value.departmentId);
        const validRole = store.roles.some((r) => r.id === value.roleId);
        const validReport = !value.reportsTo || store.employees.some((e) => e.id === value.reportsTo);
        if (!validDept || !validRole || !validReport) {
          throw new ApiError(t("people.invalidReference"), 422, "validation");
        }
        const saved = {
          todayStatus: "absent" as const,
          twoFactor: "not_set" as const,
          avatarTone: "sky" as const,
          ...existing,
          ...value,
        };
        store.employees = existing
          ? store.employees.map((e) => (e.id === editingId ? saved : e))
          : [...store.employees, saved];
        writePeople(store);
        return delay(saved);
      }),
    // Mock roster only: demo logins are fixed, so the new password is validated, never stored.
    setTemporaryPassword: (employeeId, { temporaryPassword, reason }) =>
      adminData(async () => {
        if (!readPeople().employees.some((e) => e.id === employeeId)) {
          throw new ApiError(t("people.missing"), 404, "not_found");
        }
        if (!isPasswordValid(temporaryPassword) || !reason.trim()) {
          throw new ApiError(t("api.passwordRules"), 422, "validation");
        }
        return delay(undefined);
      }),
  },
  points: {
    listForEmployee: (employeeId, month) =>
      ownOrAdminData(employeeId, () =>
        delay(
          workWithHistory().points.filter(
            (item) => item.employeeId === employeeId && item.date.startsWith(month),
          ),
        ),
      ),
  },
  attendance: {
    listForEmployee: (employeeId, month) =>
      ownOrAdminData(employeeId, () =>
        delay(
          workWithHistory().attendance.filter(
            (item) => item.employeeId === employeeId && item.date.startsWith(month),
          ),
        ),
      ),
    edit: async () => delay({ employeeId: "IA-1024", date: "2026-11-23", status: "on_time", source: "admin_edit" }),
    corrections: async () => delay([]),
    approveCorrection: async () => delay({} as AttendanceCorrection),
    rejectCorrection: async () => delay({} as AttendanceCorrection),
    myCorrections: async () => delay([]),
    requestCorrection: async () => delay({} as AttendanceCorrection),
  },
  fingerprint: {
    employees: async () => delay([]),
    link: async () => delay({ status: "ok" }),
    addToMachine: async () => delay({ status: "ok" }),
    removeFromMachine: async () => delay({ status: "ok" }),
    unmatched: async () => delay([]),
    syncNow: async () => delay({ status: "ok" }),
    status: async () => delay({ configured: false, last_error: "", devices: [], device_ids: [] }),
    machineUsers: async () => delay([]),
    today: async () =>
      delay({
        work_date: "2026-11-24",
        summary: { present: 0, not_punched: 0, on_leave: 0, off_day: 0, total: 0 },
        punched_in: [],
        not_punched: [],
        on_leave: [],
        off_day: [],
      }),
    importHistory: async () => delay({ success: true, imported_count: 0, message: "Imported 0 punches." }),
  },
  salary: {
    breakdown: (employeeId, month) =>
      ownOrAdminData(employeeId, () => {
        const row = payrollRows(readPeople().employees, workWithHistory(), readAdmin(), month).find(
          (item) => item.employeeId === employeeId,
        );
        return delay(row ?? null);
      }),
  },
};
