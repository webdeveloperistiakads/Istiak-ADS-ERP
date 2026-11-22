import { ApiError, type ApiClient, type ReauthPurpose } from "@/lib/api/types";
import { t } from "@/lib/i18n";
import { normalizeBackupCode } from "./change-authenticator-flow";

/**
 * "Confirm it's you" (POST /auth/reauthenticate): password + a 6-digit authenticator code, or
 * one unused backup code. The server grants ONE protected action of `purpose` within 5 minutes,
 * and that action spends the grant. Actions needing it today:
 *   backup_codes      → me.execute regenerateBackupCodes
 *   credential_admin  → admin temporary password, admin 2FA reset
 */
export type ReauthStage = "confirm" | "action";

/** A failure plus where it happened, so the dialog can say which part went wrong. */
export class ReauthFlowError extends Error {
  constructor(
    readonly stage: ReauthStage,
    readonly reason: unknown,
  ) {
    super(reason instanceof Error ? reason.message : t("auth.genericError"));
  }
}

const OTP_RE = /^\d{6}$/;
const BACKUP_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

/** "123 456" → "123456"; "4k7q9mz2" → "4K7Q-9MZ2". Anything else is returned trimmed. */
export function normalizeReauthCode(raw: string): string {
  const digits = raw.replace(/\s/g, "");
  return OTP_RE.test(digits) ? digits : normalizeBackupCode(raw);
}

/**
 * Local check before any request, so a typo never costs one of the five attempts.
 * `withCode` is false when 2-step verification is turned off: the password is enough.
 */
export function reauthInputError(password: string, rawCode: string, withCode = true): string | null {
  if (!withCode) return password ? null : t("auth.reauth.passwordRequired");
  if (!password || !rawCode.trim()) return t("auth.reauth.required");
  const code = normalizeReauthCode(rawCode);
  return OTP_RE.test(code) || BACKUP_RE.test(code) ? null : t("auth.reauth.codeShape");
}

/**
 * Re-check, then run the protected action exactly once. Nothing runs when the re-check fails;
 * an action failure keeps its own error (the unspent grant stays valid for a retry).
 */
export async function confirmThenRun<T>(
  auth: Pick<ApiClient["auth"], "reauthenticate">,
  input: { password: string; code: string; purpose: ReauthPurpose; withCode?: boolean },
  action: () => Promise<T>,
): Promise<T> {
  const withCode = input.withCode ?? true;
  const problem = reauthInputError(input.password, input.code, withCode);
  if (problem) throw new ReauthFlowError("confirm", new ApiError(problem, 422, "validation"));
  try {
    await auth.reauthenticate({
      currentPassword: input.password,
      ...(withCode ? { code: normalizeReauthCode(input.code) } : {}),
      purpose: input.purpose,
    });
  } catch (error) {
    throw new ReauthFlowError("confirm", error);
  }
  try {
    return await action();
  } catch (error) {
    throw new ReauthFlowError("action", error);
  }
}

/** The sentence shown in the dialog for a failure from `confirmThenRun`. */
export function reauthErrorMessage(error: unknown): string | null {
  if (!error) return null;
  const stage = error instanceof ReauthFlowError ? error.stage : "action";
  const reason = error instanceof ReauthFlowError ? error.reason : error;
  if (!(reason instanceof ApiError)) return t("auth.genericError");
  if (stage === "action") return reason.message || t("auth.genericError");
  if (reason.code === "locked") {
    const minutes = reason.details.lockedMinutes ?? 15;
    return minutes === 1 ? t("auth.lockedOne") : t("auth.locked", { minutes });
  }
  if (reason.code === "invalid_credentials") return t("auth.reauth.wrongPassword");
  if (reason.code === "invalid_code") {
    const left = reason.details.attemptsLeft;
    if (left === undefined) return t("auth.setup.invalid");
    return left === 1 ? t("auth.verify.invalidOne") : t("auth.verify.invalid", { count: left });
  }
  return reason.message || t("auth.genericError");
}
