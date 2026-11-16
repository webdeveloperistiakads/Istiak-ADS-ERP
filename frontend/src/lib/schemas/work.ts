import { z } from "zod";
import { t } from "@/lib/i18n";

export const events = [
  "check_in",
  "check_out",
  "task_completed",
  "task_overdue",
  "report_submitted",
  "report_missing",
  "overtime_approved",
] as const;

export const conditions = [
  "late_minutes",
  "early_minutes",
  "on_time_days",
  "hours_early",
  "overdue_days",
  "report_on_time",
  "report_missing",
  "approved_hours",
  "first_review",
] as const;

export const conditionEvent = {
  late_minutes: "check_in",
  early_minutes: "check_out",
  on_time_days: "check_in",
  hours_early: "task_completed",
  overdue_days: "task_overdue",
  report_on_time: "report_submitted",
  report_missing: "report_missing",
  approved_hours: "overtime_approved",
  first_review: "task_completed",
} as const;
const required = z.string().trim().min(1, t("employeeForm.required"));

export const taskSchema = z.object({
  title: required.max(150),
  client: required.max(80),
  employeeId: required,
  due: z.iso.date(),
  priority: z.enum(["low", "medium", "high"]),
  status: z.enum(["pending", "in_progress", "done", "blocked"]),
});

export const manualPointsSchema = z.object({
  employeeId: required,
  direction: z.enum(["reward", "deduct"]),
  points: z.number().int().min(1).max(100),
  reason: required.max(200, t("work.reasonMax")),
  notify: z.boolean(),
  adjustsEntryId: required.optional(),
});

export const ruleSchema = z
  .object({
    id: z.string(),
    name: required.max(100),
    event: z.enum(events),
    condition: z.enum(conditions),
    threshold: z.number().min(0).max(10000),
    direction: z.enum(["reward", "deduct"]),
    points: z.number().int().min(1).max(100),
    departmentIds: z.array(z.string()),
    maxPerDay: z.number().int().min(1).max(100),
    enabled: z.boolean(),
  })
  .refine((r) => conditionEvent[r.condition] === r.event, {
    path: ["condition"],
    message: t("work.conditionError"),
  });
