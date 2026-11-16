import { z } from "zod";
import { MOCK_TODAY } from "@/lib/clock";
import { t } from "@/lib/i18n";

export const ownTaskSchema = z
  .object({
    title: z.string().trim().min(1, t("employeeForm.required")).max(150),
    client: z.string().trim().max(80).optional(),
    note: z.string().trim().max(1000).optional(),
    priority: z.enum(["low", "medium", "high"]),
    bucket: z.enum(["today", "upcoming"]),
    due: z.iso.date().optional(),
  })
  .refine((value) => value.bucket !== "upcoming" || Boolean(value.due && value.due > MOCK_TODAY), {
    path: ["due"],
    message: t("phase8.tasks.futureDate"),
  });

export const rescheduleTaskSchema = z.iso.date().refine((date) => date >= MOCK_TODAY, {
  message: t("phase8.tasks.dateTodayOrFuture"),
});
