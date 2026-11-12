import { z } from "zod";
import { isPasswordValid } from "@/lib/auth/password-rules";
import { t } from "@/lib/i18n";

export const complaintCategories = [
  "Tools & access",
  "Facilities",
  "Workplace",
  "Salary",
  "Other",
] as const;

const required = z.string().trim().min(1, t("employeeForm.required"));

export const complaintSchema = z.object({
  subject: required.max(120),
  category: z.enum(complaintCategories),
  body: required.max(2000),
  taggedIds: z.array(z.string()),
  hideName: z.boolean(),
});
export type ComplaintValues = z.infer<typeof complaintSchema>;

/** A draft may be half-written, so nothing is required. */
export const complaintDraftSchema = z.object({
  subject: z.string().max(120),
  category: z.enum(complaintCategories),
  body: z.string().max(2000),
  taggedIds: z.array(z.string()),
  hideName: z.boolean(),
});

/** Same password rules as the first-login screen (lib/auth/password-rules.ts). */
export const passwordChangeSchema = z
  .object({
    current: z.string().min(1, t("me.profile.currentRequired")),
    next: z.string().refine(isPasswordValid, t("auth.newPassword.rulesError")),
    confirm: z.string(),
  })
  .refine((values) => values.next === values.confirm, {
    path: ["confirm"],
    message: t("auth.newPassword.mismatch"),
  })
  .refine((values) => values.next !== values.current, {
    path: ["next"],
    message: t("me.profile.samePassword"),
  });
export type PasswordChangeValues = z.infer<typeof passwordChangeSchema>;

export const reportNoteSchema = z.string().trim().max(300);
