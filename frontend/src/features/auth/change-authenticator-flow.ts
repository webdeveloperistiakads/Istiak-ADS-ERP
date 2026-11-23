import { ApiError, type ApiClient } from "@/lib/api/types";
import { t } from "@/lib/i18n";
import type { SessionUser } from "@/types";

/**
 * "Change authenticator" (docs/backend/api-contract.md, me.execute:moveAuthenticator row):
 * code → one unused backup code starts the change (it is used up);
 * setup → QR + key, a 6-digit code from the new phone confirms it;
 * codes → the eight new backup codes, shown once, then finish.
 * The old authenticator keeps working until "setup" is confirmed.
 */
export type ChangeStep = "code" | "setup" | "codes";

const BACKUP_CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

/** "4k7q9mz2", " 4K7Q-9MZ2 " and "4K7Q 9MZ2" all become "4K7Q-9MZ2". */
export function normalizeBackupCode(raw: string): string {
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return compact.length === 8 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : raw.trim().toUpperCase();
}

/** Step 1: spend the backup code. Rejects locally when the shape is wrong. */
export async function startChange(auth: ApiClient["auth"], raw: string): Promise<ChangeStep> {
  const code = normalizeBackupCode(raw);
  if (!BACKUP_CODE_RE.test(code)) throw new ApiError(t("auth.change.codeShape"), 422, "validation");
  await auth.startAuthenticatorChange(code);
  return "setup";
}

/** Step 2: the code from the new phone. Only now is the old authenticator replaced. */
export async function confirmNewAuthenticator(auth: ApiClient["auth"], otp: string): Promise<ChangeStep> {
  await auth.confirmTwoFactor(otp);
  return "codes";
}

/** Step 3: after "I saved them". Returns the finished session (authStep "done"). */
export function finishChange(auth: ApiClient["auth"]): Promise<SessionUser> {
  return auth.finishOnboarding();
}

/** The sentence under the backup-code field. */
export function backupCodeErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (!(error instanceof ApiError)) return t("auth.genericError");
  if (error.code === "locked") {
    const minutes = error.details.lockedMinutes ?? 15;
    return minutes === 1 ? t("auth.lockedOne") : t("auth.locked", { minutes });
  }
  if (error.code === "invalid_code") {
    const left = error.details.attemptsLeft;
    return left === undefined ? t("auth.change.wrongCode") : t("auth.change.wrongCodeLeft", { count: left });
  }
  if (error.code === "validation") return t("auth.change.codeShape");
  return t("auth.genericError");
}
