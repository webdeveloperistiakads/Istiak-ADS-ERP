import { z } from "zod";
import { t } from "@/lib/i18n";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const meetingSchema = z
  .object({
    id: z.string().optional(),
    date: z.iso.date(),
    title: z.string().trim().min(1, t("employeeForm.required")).max(200),
    startTime: time,
    endTime: time,
    note: z.string().trim().max(1000).optional(),
  })
  .refine((value) => value.endTime > value.startTime, {
    path: ["endTime"],
    message: t("phase8.meetings.error.endBeforeStart"),
  });

export type MeetingValues = z.infer<typeof meetingSchema>;

export const dateRangeSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((value) => value.to >= value.from);
