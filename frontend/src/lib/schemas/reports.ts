import { z } from "zod";
import { t } from "@/lib/i18n";
import { MAX_ITEM_LENGTH, MAX_NOTE_LENGTH, MAX_REPORT_ITEMS } from "@/lib/logic/reports";

const item = z.object({
  id: z.string().max(120),
  text: z.string().max(MAX_ITEM_LENGTH, t("phase8.reports.error.itemLength")),
  taskId: z.string().optional(),
  dueDate: z.iso.date().optional(),
});

const list = z.array(item).max(MAX_REPORT_ITEMS, t("phase8.reports.error.tooMany"));

export const dailyDraftSchema = z.object({
  date: z.iso.date(),
  done: list,
  upcoming: list,
  dayNote: z.string().trim().max(MAX_NOTE_LENGTH),
});

export const reportQuerySchema = z.object({
  kind: z.enum(["daily", "weekly", "monthly"]).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  employeeId: z.string().optional(),
  departmentId: z.string().optional(),
  page: z.number().int().min(1).optional(),
});
