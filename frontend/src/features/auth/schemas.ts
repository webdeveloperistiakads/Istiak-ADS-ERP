import { z } from "zod";
import { isBackupCodeFormat, isOtpFormat } from "@/lib/auth/otp";
import { isPasswordValid } from "@/lib/auth/password-rules";
import { t } from "@/lib/i18n";

export const loginSchema = z.object({
  username: z.string().trim().min(1, t("auth.login.usernameRequired")),
  password: z.string().min(1, t("auth.login.passwordRequired")),
  remember: z.boolean(),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const newPasswordSchema = z
  .object({
    password: z.string().refine(isPasswordValid, t("auth.newPassword.rulesError")),
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, {
    path: ["confirm"],
    message: t("auth.newPassword.mismatch"),
  });
export type NewPasswordValues = z.infer<typeof newPasswordSchema>;

export const otpSchema = z.object({
  code: z.string().refine(isOtpFormat, t("auth.verify.codeRequired")),
});
export type OtpValues = z.infer<typeof otpSchema>;

/** 2FA entry: a 6-digit code, or a backup code when `useBackup` is on. */
export const verifySchema = z
  .object({
    code: z.string(),
    useBackup: z.boolean(),
    trustDevice: z.boolean(),
  })
  .superRefine((values, context) => {
    const valid = values.useBackup ? isBackupCodeFormat(values.code) : isOtpFormat(values.code);
    if (!valid) {
      context.addIssue({
        code: "custom",
        path: ["code"],
        message: t(values.useBackup ? "auth.verify.backupFormat" : "auth.verify.codeRequired"),
      });
    }
  });
export type VerifyValues = z.infer<typeof verifySchema>;

export const forgotSchema = z.object({
  username: z.string().trim().min(1, t("auth.login.usernameRequired")),
});
export type ForgotValues = z.infer<typeof forgotSchema>;

export const backupConfirmSchema = z.object({
  saved: z.boolean().refine((value) => value, t("auth.backup.confirmRequired")),
});
export type BackupConfirmValues = z.infer<typeof backupConfirmSchema>;
