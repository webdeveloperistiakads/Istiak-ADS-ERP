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

export type Decision = "pending" | "approved" | "rejected";
export interface KpiCandidate {
  id: string;
  employeeId: string;
  eventId: string;
  ruleId: string;
  ruleVersion: string;
  ruleName: string;
  eventDate: string;
  proposedPoints: number;
  reason: string;
  status: Decision;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionReason?: string;
  appliedEntryId?: string;
}

export interface KpiQuery { status?: Decision; employeeId?: string; month?: string }
export interface KpiApi {
  candidates(query?: KpiQuery): Promise<KpiCandidate[]>;
  mine(query?: { month?: string }): Promise<KpiCandidate[]>;
  decide(id: string, input: { status: "approved" | "rejected"; reason?: string }): Promise<KpiCandidate>;
}
