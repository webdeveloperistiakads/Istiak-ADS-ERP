import type { AttendanceRecord, Employee, PointEntry, TaskStatus } from "@/types";

export interface WorkTask {
  id: string; title: string; client: string; employeeId: string; due: string;
  priority: "low" | "medium" | "high"; status: TaskStatus; completed?: string;
  /** Full name of the person who assigned the task. */
  assignedBy?: string;
  /** Short progress note shown to the assignee. */
  note?: string;
  /** Deadline time on the due date (`HH:mm`); end of day when missing. */
  dueTime?: string;
}

/** The parts of an employee record that colleagues may see. */
export type PublicEmployee = Pick<Employee, "id" | "fullName" | "departmentId" | "avatarTone">;

export interface OvertimeEntry {
  id: string; employeeId: string; date: string; officeEnd: string; checkOut: string;
  reason: string; status: "pending" | "approved" | "rejected"; awarded: number;
}

export type RuleEvent = "check_in" | "check_out" | "task_completed" | "task_overdue" | "report_submitted" | "report_missing" | "overtime_approved";

export type RuleCondition = "late_minutes" | "early_minutes" | "on_time_days" | "hours_early" | "overdue_days" | "report_on_time" | "report_missing" | "approved_hours" | "first_review";

export interface KpiRule {
  id: string; name: string; event: RuleEvent; condition: RuleCondition; threshold: number;
  direction: "reward" | "deduct"; points: number; departmentIds: string[]; maxPerDay: number; enabled: boolean;
}

export interface MockEvent {
  id: string; employeeId: string; date: string; event: RuleEvent; condition: RuleCondition; value: number;
}

export interface ProductivityRecord {
  employeeId: string; date: string; score: number; previousRank: number; insight: string
}

export interface WorkPoint extends PointEntry {
  notify?: boolean; overtimeId?: string;
  idempotencyKey?: string;
  requestFingerprint?: string;
}

export interface WorkData {
  tasks: WorkTask[]; attendance: AttendanceRecord[]; overtime: OvertimeEntry[];
  rules: KpiRule[]; events: MockEvent[]; points: WorkPoint[]; productivity: ProductivityRecord[];
  lastSync: string;
}

export type WorkCommand =
  | {
    kind: "createTask"; value: Omit<WorkTask, "id">
  }
  | {
    kind: "taskStatus"; id: string; status: TaskStatus
  }
  | {
    kind: "sync"
  }
  | {
    kind: "overtime"; ids: string[]; status: "approved" | "rejected"
  }
  | {
    kind: "rule"; value: KpiRule
  }
  | {
    kind: "deleteRule"; id: string
  }
  | {
    kind: "manual"; idempotencyKey: string; value: {
      employeeId: string; direction: "reward" | "deduct"; points: number; reason: string; notify: boolean;
      adjustsEntryId?: string
    }
  };

export interface RankedEmployee {
  employee: PublicEmployee; rank: number; value: number; previousRank?: number; insight?: string
}
