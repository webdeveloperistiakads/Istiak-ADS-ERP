import { formatDayMonth, formatTime, parseDate } from "@/lib/format";
import { t } from "@/lib/i18n";

/** The sentence about the current set's expiry, or null when there is no current set. */
export function backupCodeExpiryText(set: {
  backupCodesExpireAt?: string;
  backupCodesExpired?: boolean;
}): string | null {
  const at = set.backupCodesExpireAt;
  if (!at) return null;
  // The server sends business (Dhaka) date and time, so no browser time zone is applied.
  return t(set.backupCodesExpired ? "me.profile.codesExpiredOn" : "me.profile.codesValidUntil", {
    date: `${formatDayMonth(at.slice(0, 10))} ${parseDate(at.slice(0, 10)).getFullYear()}`,
    time: formatTime(at.slice(11, 16)),
  });
}
