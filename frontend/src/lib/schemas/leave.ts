import { z } from "zod";
import { t } from "@/lib/i18n";

export const leaveSchema = z
  .object({
    from: z.iso.date(t("phase8.leave.pickDates")),
    to: z.iso.date(t("phase8.leave.pickDates")),
    reason: z.string().trim().min(1, t("employeeForm.required")).max(1000),
  })
  .refine((value) => value.to >= value.from, {
    path: ["to"],
    message: t("phase8.leave.error.range"),
  });

export type LeaveValues = z.infer<typeof leaveSchema>;

/** Approving needs no reason; rejecting needs one. */
export const decisionSchema = z
  .object({
    status: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((value) => value.status === "approved" || Boolean(value.reason), {
    path: ["reason"],
    message: t("phase8.leave.reasonRequired"),
  });
