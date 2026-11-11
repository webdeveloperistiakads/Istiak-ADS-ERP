export const OTP_LENGTH = 6;

/** Exactly six digits. */
export function isOtpFormat(code: string): boolean {
  return /^\d{6}$/.test(code);
}

/**
 * MOCK check, not real TOTP: only the fixed demo code passes, and 000000
 * stays rejected so the error state is easy to see.
 */
export function mockCheckOtp(code: string, expected: string): boolean {
  return isOtpFormat(code) && code !== "000000" && code === expected;
}

/** Backup codes look like 4K7Q-9MZ2. Case and spaces are forgiven. */
export function normalizeBackupCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isBackupCodeFormat(code: string): boolean {
  return /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizeBackupCode(code));
}
