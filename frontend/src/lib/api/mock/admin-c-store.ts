import { ApiError } from "../types";
import type { AdminCommand, AdminData, SalaryChangeInput } from "../admin-c-types";
import type { WorkData } from "../work-types";
import { initialAdmin, mockDevices, mockStellar } from "./data/admin-c";
import { readPeople, writePeople } from "./store";
import { readWork, executeWork } from "./work-store";
import { incrementSchema, replySchema, resetSchema, settingsSchema } from "@/lib/schemas/admin-c";
import { baseForMonth, isMonthClosed, payrollRows } from "@/lib/logic/admin-c";
import { chainErrors, changesFor, convertLegacy, draftEntry, hasHistory } from "@/lib/logic/salary";
import { migrateComplaint, unresolvedCount } from "@/lib/logic/complaints";
import { MOCK_SYNC_TIME, MOCK_TODAY } from "@/lib/clock";
import { isLate } from "@/lib/payroll";
import { t } from "@/lib/i18n";
import { BACKUP_CODE_COUNT } from "@/lib/auth/backup-codes";
import { effectiveAttendance } from "@/lib/logic/leave";
import { readPhase8 } from "./phase8-store";
import { clearCodes, codesLeft } from "./backup-code-store";
const key = "ia.mock.admin-c.v1";
const latePolicyMigrationKey = "ia.mock.late-policy.v2";

/** Admin data with the live "codes left" count of every employee. */
export function withBackupCounts(data: AdminData): AdminData {
  return {
    ...data,
    security: data.security.map((item) => ({ ...item, backupCodesLeft: codesLeft(item.employeeId) })),
  };
}

export function readAdmin(): AdminData {
  if (typeof window === "undefined") return initialAdmin();
  const raw = window.sessionStorage.getItem(key);
  const data = raw ? (JSON.parse(raw) as AdminData) : initialAdmin();
  // Complaints saved before Phase 8 had one status; read them in the new model.
  data.complaints = data.complaints.map(migrateComplaint);
  // Saved before B17-2: devices had made-up names/locations and there was no Stellar status.
  data.stellar ??= structuredClone(mockStellar);
  if (data.devices.some((device) => !("punches" in device))) data.devices = structuredClone(mockDevices);
  if (!window.sessionStorage.getItem(latePolicyMigrationKey)) {
    // Migrate the old default once. Explicitly customized thresholds and all
    // finalized payroll policies remain intact.
    if (data.settings.latesPerDeduction === 2) {
      data.settings.latesPerDeduction = 3;
    }
    data.settings.salaryDayDivisor = 30;
    writeAdmin(data);
    window.sessionStorage.setItem(latePolicyMigrationKey, "done");
  }
  return data;
}

export function writeAdmin(data: AdminData) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
}

/** Work data as screens and payroll read it: earlier months' points are added
 * and approved Paid Leave is applied to attendance. Never write this back. */
export function workWithHistory(data = readWork()): WorkData {
  return {
    ...data,
    attendance: effectiveAttendance(data.attendance, readPhase8().leave, readPeople().employees),
    points: [
      ...data.points,
      ...readAdmin().historicalPoints.map((point) =>
        point.source.kind === "rule" ? { ...point, candidateId: `legacy:${point.id}` } : point,
      ),
    ],
  };
}

export function sessionEmployees() {
  const records = workWithHistory().attendance;
  const policy = readAdmin().settings;
  return readPeople().employees.map((employee) => {
    const record = records.find((item) => item.employeeId === employee.id && item.date === MOCK_TODAY);
    if (!record) return employee;
    const todayStatus =
      record.status === "leave"
        ? ("leave" as const)
        : !record.checkIn
          ? ("absent" as const)
          : isLate(record.checkIn, employee.officeStart, policy.graceMinutes)
            ? ("late" as const)
            : ("on_time" as const);
    return {
      ...employee,
      todayStatus,
    };
  });
}

export function needsTwoFactorSetup(employeeId: string) {
  return readAdmin().resets.some((item) => item.employeeId === employeeId && item.pending);
}

export function finishTwoFactorReset(employeeId: string) {
  const data = readAdmin();
  if (!needsTwoFactorSetup(employeeId)) return;
  data.resets = data.resets.map((item) =>
    item.employeeId === employeeId
      ? {
          ...item,
          pending: false,
        }
      : item,
  );
  data.security = data.security.map((item) =>
    item.employeeId === employeeId
      ? {
          ...item,
          backupCodesLeft: BACKUP_CODE_COUNT,
          lastLogin: `${MOCK_TODAY}T${MOCK_SYNC_TIME}`,
        }
      : item,
  );
  const people = readPeople();
  people.employees = people.employees.map((employee) =>
    employee.id === employeeId
      ? {
          ...employee,
          twoFactor: "on",
        }
      : employee,
  );
  writePeople(people);
  writeAdmin(data);
}

export async function executeAdmin(command: AdminCommand, adminName = "Sadia Karim"): Promise<AdminData> {
  const data = readAdmin();
  const people = readPeople();
  const invalid = () => {
    throw new ApiError(t("work.invalid"), 422, "validation");
  };
  switch (command.kind) {
    default:
      // Unknown or retired commands (for example the old "complaintStatus") are refused.
      invalid();
      break;
    case "settings": {
      data.settings = settingsSchema.parse(command.value);
      const rule = readWork().rules.find((item) => item.id === "R1");
      if (rule) {
        await executeWork({
          kind: "rule",
          value: {
            ...rule,
            threshold: data.settings.graceMinutes,
            enabled: data.settings.lateKpiEnabled,
          },
        });
      }
      break;
    }
    case "increment": {
      const value = incrementSchema.parse(command);
      const employee = people.employees.find((item) => item.id === value.employeeId);
      if (!employee || isMonthClosed(value.effectiveDate.slice(0, 7))) invalid();
      data.increments.push({
        ...value,
        id: crypto.randomUUID(),
      });
      if (value.effectiveDate <= MOCK_TODAY) {
        employee!.baseSalary += value.amount;
        writePeople(people);
      }
      break;
    }
    case "salaryChange":
    case "salaryChangeEdit":
    case "salaryChangeDelete":
    case "salaryBulk": {
      data.salaryHistory ??= [];
      const finalizedMonths = data.finalized.map((item) => item.month);
      const target =
        command.kind === "salaryChangeEdit" || command.kind === "salaryChangeDelete"
          ? data.salaryHistory.find((item) => item.id === command.id)
          : undefined;
      if ((command.kind === "salaryChangeEdit" || command.kind === "salaryChangeDelete") && !target) invalid();
      // The employees touched and what to do to each one's chain.
      const jobs: { employeeId: string; input?: SalaryChangeInput }[] =
        command.kind === "salaryBulk"
          ? command.items.map((item) => ({
              employeeId: item.employeeId,
              input: {
                amount: item.amount,
                changeType: "initial" as const,
                effectiveMonth: command.effectiveMonth,
                reason: "",
              },
            }))
          : [
              {
                employeeId: command.kind === "salaryChange" ? command.employeeId : target!.employeeId,
                input: command.kind === "salaryChangeDelete" ? undefined : command,
              },
            ];
      if (command.kind === "salaryBulk" && !jobs.length) invalid();
      const history = structuredClone(data.salaryHistory);
      for (const job of jobs) {
        const employee = people.employees.find((item) => item.id === job.employeeId);
        if (!employee) invalid();
        // First write for an employee still on the legacy base + increments: move it into history.
        if (!history.some((item) => item.employeeId === employee!.id)) {
          if (command.kind === "salaryBulk" && (employee!.baseSalary > 0 || data.increments.some((i) => i.employeeId === employee!.id))) invalid();
          history.push(...convertLegacy(employee!, data.increments, adminName, MOCK_TODAY));
        }
        const rest = history.filter((item) => item.employeeId === employee!.id && item.id !== target?.id);
        const joining = (employee!.joiningDate ?? "0000-00").slice(0, 7);
        const touched = [job.input?.effectiveMonth, target?.effectiveMonth].filter(Boolean) as string[];
        if (touched.some((month) => finalizedMonths.includes(month))) {
          throw new ApiError(t("salaryEdit.err.finalized"), 409, "conflict");
        }
        if (target && command.kind === "salaryChangeDelete") {
          if (target.changeType === "initial" && rest.length) invalid();
          const chain = changesFor(rest, employee!.id);
          if (Object.keys(chainErrors(chain, joining)).length) invalid();
          history.splice(0, history.length, ...history.filter((item) => item.id !== target.id));
        } else if (job.input) {
          const entry = {
            ...draftEntry(employee!.id, job.input, target?.id ?? `SC-${crypto.randomUUID()}`, target?.createdAt ?? new Date().toISOString()),
            changedBy: target?.changedBy ?? adminName,
            ...(target ? { editedBy: adminName, editedAt: new Date().toISOString() } : {}),
          };
          const chain = changesFor([...rest, { ...entry, reason: job.input.reason.trim() }], employee!.id);
          if (Object.keys(chainErrors(chain, joining)).length) invalid();
          const at = history.findIndex((item) => item.id === entry.id);
          if (at >= 0) history[at] = { ...entry, reason: job.input.reason.trim() };
          else history.push({ ...entry, reason: job.input.reason.trim() });
        }
      }
      // Rewrite the running old/new on every touched chain, and today's base on the employee.
      const touchedIds = new Set(jobs.map((job) => job.employeeId));
      data.salaryHistory = [
        ...history.filter((item) => !touchedIds.has(item.employeeId)),
        ...[...touchedIds].flatMap((id) => changesFor(history, id)),
      ];
      for (const id of touchedIds) {
        const employee = people.employees.find((item) => item.id === id)!;
        if (!hasHistory(data.salaryHistory, id)) {
          // Everything was deleted: the legacy base + increments are gone with it (server: salary_migrated).
          employee.baseSalary = 0;
          data.increments = data.increments.filter((item) => item.employeeId !== id);
        } else {
          employee.baseSalary = baseForMonth(employee, MOCK_TODAY.slice(0, 7), data.increments, data.salaryHistory);
        }
      }
      writePeople(people);
      break;
    }
    case "finalize": {
      if (!isMonthClosed(command.month) || data.finalized.some((item) => item.month === command.month))
        invalid();
      const work = workWithHistory();
      const { pointValue, graceMinutes, latesPerDeduction, salaryDayDivisor } = data.settings;
      data.finalized.push({
        month: command.month,
        rows: payrollRows(people.employees, work, data, command.month),
        policy: {
          pointValue,
          graceMinutes,
          latesPerDeduction,
          salaryDayDivisor,
        },
        points: work.points.filter((point) => point.date.startsWith(command.month)),
        attendance: work.attendance.filter((record) => record.date.startsWith(command.month)),
      });
      break;
    }
    case "reply": {
      const value = replySchema.parse(command);
      const complaint = data.complaints.find((item) => item.id === value.id);
      if (!complaint) invalid();
      complaint!.messages.push({
        id: crypto.randomUUID(),
        author: adminName,
        body: value.body,
        internal: value.internal,
        time: MOCK_SYNC_TIME,
      });
      break;
    }
    case "reset2fa": {
      const value = resetSchema.parse(command);
      const employee = people.employees.find((item) => item.id === value.employeeId);
      if (!employee) invalid();
      employee!.twoFactor = "not_set";
      data.security = data.security.map((item) =>
        item.employeeId === value.employeeId
          ? {
              ...item,
              backupCodesLeft: 0,
            }
          : item,
      );
      clearCodes(value.employeeId);
      data.resets.push({
        employeeId: value.employeeId,
        reason: value.reason,
        by: adminName,
        pending: true,
      });
      writePeople(people);
      break;
    }
  }
  writeAdmin(data);
  return structuredClone(data);
}

/** Sidebar badge: complaints in Review or Unsolved, whatever their validity. */
export function openComplaintCount() {
  return unresolvedCount(readAdmin().complaints);
}
