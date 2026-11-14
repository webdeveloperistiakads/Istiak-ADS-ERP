import type { TaskInput } from "../phase8-types";
import type { WorkTask } from "../work-types";
import type { TaskStatus } from "@/types";
import { MOCK_NOW_TIME, MOCK_TODAY } from "@/lib/clock";
import { ownTaskSchema, rescheduleTaskSchema } from "@/lib/schemas/tasks";
import { t } from "@/lib/i18n";
import { ApiError } from "../types";
import { readWork, writeWork } from "./work-store";

const timestamp = () => new Date(`${MOCK_TODAY}T${MOCK_NOW_TIME}:00+06:00`).toISOString();
const invalid = () => new ApiError(t("work.invalid"), 422, "validation");

function ownTask(tasks: WorkTask[], employeeId: string, id: string) {
  const task = tasks.find((item) => item.id === id && item.employeeId === employeeId);
  if (!task) throw new ApiError(t("phase8.tasks.notFound"), 404, "not_found");
  return task;
}

export function createOwnTask(employeeId: string, input: TaskInput): WorkTask {
  const parsed = ownTaskSchema.safeParse(input);
  if (!parsed.success) throw invalid();
  const value = parsed.data;
  const due = value.bucket === "today" ? MOCK_TODAY : value.due!;
  const task: WorkTask = {
    id: crypto.randomUUID(),
    employeeId,
    title: value.title,
    client: value.client ?? "",
    note: value.note,
    due,
    originalDue: due,
    priority: value.priority,
    status: "pending",
    createdBy: employeeId,
    createdAt: timestamp(),
    updatedAt: timestamp(),
  };
  const data = readWork();
  data.tasks.unshift(task);
  writeWork(data);
  return structuredClone(task);
}

export function rescheduleOwnTask(employeeId: string, id: string, due: string): WorkTask {
  if (!rescheduleTaskSchema.safeParse(due).success) throw invalid();
  const data = readWork();
  const task = ownTask(data.tasks, employeeId, id);
  if (task.status === "done") throw new ApiError(t("phase8.tasks.completedLocked"), 409, "conflict");
  task.due = due;
  task.updatedAt = timestamp();
  writeWork(data);
  return structuredClone(task);
}

export function setOwnTaskStatus(employeeId: string, id: string, status: TaskStatus): WorkTask {
  if (!["pending", "in_progress", "done", "blocked"].includes(status)) throw invalid();
  const data = readWork();
  const task = ownTask(data.tasks, employeeId, id);
  task.status = status;
  task.updatedAt = timestamp();
  task.completed = status === "done" ? MOCK_TODAY : undefined;
  const eventId = `task-completed:${task.id}`;
  if (status === "done" && !data.events.some((event) => event.id === eventId)) {
    const deadline = new Date(`${task.originalDue}T${task.dueTime ?? "23:59"}:00+06:00`).getTime();
    data.events.push({
      id: eventId,
      employeeId,
      date: MOCK_TODAY,
      event: "task_completed",
      condition: "hours_early",
      value: Math.max(0, (deadline - new Date(timestamp()).getTime()) / 3600000),
    });
  }
  writeWork(data);
  return structuredClone(task);
}
