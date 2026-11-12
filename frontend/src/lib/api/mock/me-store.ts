import { bytesToMb, selectMyData, validateReportFile } from "@/lib/logic/me";
import { cleanComplaint, mentionRecipients } from "@/lib/logic/complaints";
import { mentionDirectory } from "./complaint-store";
import { addNotice, PHASE8_KEY, readPhase8 } from "./phase8-store";
import {
  complaintDraftSchema,
  complaintSchema,
  passwordChangeSchema,
  reportNoteSchema,
} from "@/lib/schemas/me";
import { MOCK_NOW_TIME, MOCK_PASSWORD_CHANGED_FALLBACK, MOCK_TODAY } from "@/lib/clock";
import { t } from "@/lib/i18n";
import type { ComplaintInput, MyCommand, MyCommandResult, MyData } from "../me-types";
import { ApiError } from "../types";
import { readAdmin, workWithHistory } from "./admin-c-store";
import { codesLeft, regenerateCodes } from "./backup-code-store";
import { findDemoAccount } from "./data/demo-accounts";
import { readPeople } from "./store";
import { setOwnTaskStatus } from "./task-store";
import { readWork } from "./work-store";
import { commitMockRecords } from "./transaction";
import { queueAutomaticEvent } from "@/lib/logic/kpi";

/**
 * MOCK ONLY. Small per-person state that belongs to no admin screen:
 * complaint drafts, the date a password was last changed, and which
 * notifications were read. Kept in sessionStorage like the other mock stores.
 */
const key = "ia.mock.me.v1";

interface MeStore {
  drafts: Record<string, ComplaintInput>;
  passwordChangedOn: Record<string, string>;
  /** Notification IDs each username has read. */
  readNotifications: Record<string, string[]>;
}

const emptyStore = (): MeStore => ({ drafts: {}, passwordChangedOn: {}, readNotifications: {} });

function readMe(): MeStore {
  if (typeof window === "undefined") return emptyStore();
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? { ...emptyStore(), ...(JSON.parse(raw) as Partial<MeStore>) } : emptyStore();
  } catch {
    return emptyStore();
  }
}

function writeMe(store: MeStore) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(store));
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
}

export function readNotificationIds(username: string): string[] {
  return readMe().readNotifications[username] ?? [];
}

export function writeNotificationIds(username: string, ids: string[]) {
  const store = readMe();
  store.readNotifications[username] = ids;
  writeMe(store);
}

const invalid = (message = t("work.invalid")) => new ApiError(message, 422, "validation");

const authenticatorDevices: Record<string, string> = {
  "IA-1001": "Pixel 7",
  "IA-1002": "iPhone 14",
  "IA-1003": "Galaxy S23",
  "IA-1004": "iPhone 13",
  "IA-1005": "Pixel 6a",
  "IA-1006": "Galaxy S22",
  "IA-1016": "Galaxy A54",
};

/** Everything the employee panel shows for one person, or null for an unknown ID. */
export function readMyData(employeeId: string): MyData | null {
  const people = readPeople();
  const admin = readAdmin();
  const employee = people.employees.find((item) => item.id === employeeId);
  const security = admin.security.find((item) => item.employeeId === employeeId);

  return selectMyData({
    employeeId,
    employees: people.employees,
    departments: people.departments,
    roles: people.roles,
    work: workWithHistory(),
    admin,
    today: MOCK_TODAY,
    complaintDraft: readMe().drafts[employeeId] ?? null,
    accounts: mentionDirectory(),
    complaintLabels: {
      anonymous: t("dashboard.anonymous"),
      you: t("phase8.complaints.you"),
      youHidden: t("phase8.complaints.youHidden"),
    },
    security: {
      backupCodesLeft: codesLeft(employeeId),
      lastLogin: security?.lastLogin,
      passwordChangedOn: readMe().passwordChangedOn[employeeId] ?? MOCK_PASSWORD_CHANGED_FALLBACK,
      twoFactorSetOn: employee?.twoFactor === "on" ? employee.joiningDate : undefined,
      authenticatorDevice: authenticatorDevices[employeeId] ?? "Pixel 7",
    },
  });
}

function nextComplaintId(ids: string[]): string {
  const highest = Math.max(0, ...ids.map((id) => Number(id.replace(/\D/g, "")) || 0));
  return "C-" + String(highest + 1).padStart(4, "0");
}

/** Runs one employee action. Every action is checked against the signed-in person's ID. */
export async function executeMy(
  employeeId: string,
  username: string,
  command: MyCommand,
): Promise<MyCommandResult> {
  const people = readPeople();
  const employee = people.employees.find((item) => item.id === employeeId);
  if (!employee) throw invalid();
  let newCodes: string[] | undefined;

  switch (command.kind) {
    case "taskStatus": {
      // An employee may only move their own tasks; the admin board reads the same store.
      setOwnTaskStatus(employeeId, command.id, command.status);
      break;
    }

    case "submitReport": {
      const fileError = validateReportFile({
        name: command.fileName,
        size: command.fileSize,
        type: command.fileType,
      });
      if (fileError) throw invalid(t(`me.report.error.${fileError}`));
      const note = reportNoteSchema.parse(command.note);
      const admin = readAdmin();
      const id = MOCK_TODAY + "-" + employeeId;
      const existing = admin.reports.find((report) => report.id === id);
      if (existing?.submittedAt) throw invalid(t("me.report.alreadySubmitted"));
      const report = {
        id,
        employeeId,
        date: MOCK_TODAY,
        submittedAt: MOCK_TODAY + "T" + MOCK_NOW_TIME,
        sizeMb: bytesToMb(command.fileSize),
        // Mock: the PDF is not read, so the preview shows the note.
        pages: [[t("me.report.mockPageTitle"), note || t("me.report.mockPageBody")]],
        summary: note || t("me.report.mockSummary"),
      };
      admin.reports = existing
        ? admin.reports.map((item) => (item.id === id ? report : item))
        : [...admin.reports, report];
      const work = readWork();
      queueAutomaticEvent(work, {
        id: `report-submitted:${id}`, employeeId, date: MOCK_TODAY,
        event: "report_submitted", condition: "report_on_time", value: 1,
      }, people.employees);
      commitMockRecords({ "ia.mock.admin-c.v1": admin, "ia.mock.work.v1": work });
      break;
    }

    case "saveComplaintDraft": {
      const draft = complaintDraftSchema.parse(command.value);
      const store = readMe();
      store.drafts[employeeId] = draft;
      writeMe(store);
      break;
    }

    case "sendComplaint": {
      const accounts = mentionDirectory();
      const knownIds = accounts.map((item) => item.id);
      const value = complaintSchema.parse(cleanComplaint(command.value, employeeId, knownIds));
      const admin = readAdmin();
      const complaintId = nextComplaintId(admin.complaints.map((item) => item.id));
      admin.complaints.unshift({
        id: complaintId,
        title: value.subject,
        category: value.category,
        employeeId,
        taggedIds: value.taggedIds,
        hideName: value.hideName,
        raisedAt: MOCK_TODAY + "T" + MOCK_NOW_TIME,
        resolution: "review",
        validity: "unassessed",
        messages: [
          {
            id: crypto.randomUUID(),
            author: employee.fullName,
            body: value.body,
            time: MOCK_NOW_TIME,
            internal: false,
          },
        ],
      });
      // Only a sent complaint notifies people; drafts and typing never do.
      const phase8 = readPhase8();
      const authorLabel = value.hideName ? t("dashboard.anonymous") : employee.fullName;
      addNotice(phase8, {
        id: `complaint-new:${complaintId}`,
        to: "admin",
        title: t("phase8.complaints.notice.new", { category: value.category }),
        body: value.subject,
      });
      // A tagged admin already gets the inbox alert above, so only employees are told here.
      for (const account of mentionRecipients(value.taggedIds, employeeId, accounts)) {
        if (account.role !== "employee") continue;
        addNotice(phase8, {
          id: `complaint-tag:${complaintId}:${account.id}`,
          to: account.id,
          title: t("phase8.complaints.notice.tagged"),
          body: `${value.subject} · ${authorLabel}`,
        });
      }
      commitMockRecords({ "ia.mock.admin-c.v1": admin, [PHASE8_KEY]: phase8 });
      const store = readMe();
      delete store.drafts[employeeId];
      writeMe(store);
      break;
    }

    case "changePassword": {
      const value = passwordChangeSchema.parse({ ...command, confirm: command.next });
      // Mock check against the demo account. The demo password itself never
      // changes, so the documented demo logins keep working.
      if (findDemoAccount(username)?.password !== value.current) {
        throw new ApiError(t("me.profile.wrongCurrent"), 422, "invalid_credentials");
      }
      const store = readMe();
      store.passwordChangedOn[employeeId] = MOCK_TODAY;
      writeMe(store);
      break;
    }

    case "moveAuthenticator":
      // Mock: the real flow shows a new QR code. Nothing changes here.
      break;

    case "regenerateBackupCodes": {
      if (employee.twoFactor !== "on") throw invalid(t("me.profile.twoFactorFirst"));
      // Eight new codes, returned once. Every old code stops working.
      newCodes = regenerateCodes(employeeId);
      break;
    }
  }

  const data = readMyData(employeeId);
  if (!data) throw invalid();
  return { data: structuredClone(data), backupCodes: newCodes };
}
