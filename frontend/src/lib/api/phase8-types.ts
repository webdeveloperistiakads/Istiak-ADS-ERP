import type { TaskStatus } from "@/types";
import type { WorkTask } from "./work-types";

export interface TaskInput {
  title: string;
  client?: string;
  note?: string;
  priority: "low" | "medium" | "high";
  bucket: "today" | "upcoming";
  due?: string;
}

export interface TasksApi {
  mine(): Promise<WorkTask[]>;
  create(input: TaskInput): Promise<WorkTask>;
  reschedule(id: string, due: string): Promise<WorkTask>;
  setStatus(id: string, status: TaskStatus): Promise<WorkTask>;
}
