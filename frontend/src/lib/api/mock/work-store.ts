import type { WorkCommand, WorkData } from "@/lib/api/work-types";
import { manualPointsSchema, ruleSchema } from "@/lib/schemas/work";
import { overtimeMinutes, overtimePoints } from "@/lib/logic/work";
import { MOCK_TODAY } from "@/lib/clock";
import { t } from "@/lib/i18n";
import { ApiError } from "../types";
import { readPeople } from "./store";
import { initialWork } from "./data/work";
const key = "ia.mock.work.v1";

export function readWork(): WorkData {
  const raw = typeof window === "undefined" ? null : window.sessionStorage.getItem(key);
  const data = raw ? JSON.parse(raw) as WorkData : initialWork();
  data.tasks = data.tasks.map((task) => ({
    ...task,
    createdBy: task.createdBy ?? task.employeeId,
    createdAt: task.createdAt ?? "2026-11-01T04:00:00.000Z",
    updatedAt: task.updatedAt ?? "2026-11-01T04:00:00.000Z",
    originalDue: task.originalDue ?? task.due,
    legacyAssignedBy: task.legacyAssignedBy ?? task.assignedBy,
  }));
  return data;
}

export function writeWork(data: WorkData) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
}

export async function executeWork(
  command: WorkCommand,
  actor?: { username: string; fullName: string },
): Promise<WorkData> {
  const data = readWork();
  const employees = readPeople().employees;
  const invalid = () => {
    throw new ApiError(t("work.invalid"), 422, "validation");
  };
      if (command.kind === "sync") {
        data.lastSync = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Dhaka",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        }).format(new Date());
      }
      else
        if (command.kind === "overtime") {
          for (const id of new Set(command.ids)) {
            const row = data.overtime.find((r) => r.id === id);
            if (!row)
              invalid();
            if (row!.status !== "pending")
              continue;
            const approved = data.overtime.filter((r) => r.employeeId === row!.employeeId && r.date === row!.date && r.status === "approved").reduce((sum, r) => sum + overtimeMinutes(r), 0);
            row!.awarded = command.status === "approved" ? overtimePoints(overtimeMinutes(row!), approved) : 0;
            row!.status = command.status;
            if (row!.awarded)
              data.points.unshift({
                id: crypto.randomUUID(),
                employeeId: row!.employeeId,
                date: row!.date,
                points: row!.awarded,
                reason: row!.reason,
                source: {
                  kind: "rule",
                  ruleName: "Overtime approved"
                },
                overtimeId: row!.id
              });
          }
        }
        else
          if (command.kind === "rule") {
            const value = ruleSchema.parse(command.value);
            if (value.departmentIds.some((id) => !readPeople().departments.some((d) => d.id === id)))
              invalid();
            const index = data.rules.findIndex((r) => r.id === value.id);
            if (index < 0)
              data.rules.push({
                ...value,
                id: crypto.randomUUID()
              });
            else
              data.rules[index] = value;
          }
          else
            if (command.kind === "deleteRule") {
              data.rules = data.rules.filter((r) => r.id !== command.id);
            }
            else {
              if (command.kind !== "manual") {
                throw new ApiError(t("work.invalid"), 422, "validation");
              }
              if (!actor) {
                throw new ApiError(t("api.unauthenticated"), 401, "unauthenticated");
              }
              const parsed = manualPointsSchema.safeParse(command.value);
              if (!parsed.success) {
                throw new ApiError(t("work.invalid"), 422, "validation");
              }
              const value = parsed.data;
              if (!command.idempotencyKey?.trim() || command.idempotencyKey.length > 100) invalid();
              if (!employees.some((e) => e.id === value.employeeId))
                invalid();
              const fingerprint = JSON.stringify({ ...value, actor: actor.username });
              const existing = data.points.find((point) => point.idempotencyKey === command.idempotencyKey);
              if (existing) {
                if (existing.requestFingerprint !== fingerprint) {
                  throw new ApiError(t("work.adjustmentConflict"), 409, "conflict");
                }
                return structuredClone(data);
              }
              if (value.adjustsEntryId) {
                const original = data.points.find((point) => point.id === value.adjustsEntryId);
                const signed = value.points * (value.direction === "reward" ? 1 : -1);
                if (!original || original.employeeId !== value.employeeId || original.points * signed >= 0) invalid();
              }
              data.points.unshift({
                id: crypto.randomUUID(),
                employeeId: value.employeeId,
                date: MOCK_TODAY,
                points: value.points * (value.direction === "reward" ? 1 : -1),
                reason: value.reason,
                notify: value.notify,
                createdAt: MOCK_TODAY + "T11:30:00+06:00",
                createdBy: actor.username,
                adjustsEntryId: value.adjustsEntryId,
                idempotencyKey: command.idempotencyKey,
                requestFingerprint: fingerprint,
                source: {
                  kind: "manual",
                  by: actor.fullName
                }
              });
            }
  try {
    window.sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
  return structuredClone(data);
}
