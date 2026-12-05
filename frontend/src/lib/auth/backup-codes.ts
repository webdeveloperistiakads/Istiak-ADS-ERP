import { isBackupCodeFormat, normalizeBackupCode } from "./otp";

/**
 * Backup codes: eight per account, reusable until the set is replaced or expires
 * five calendar years after it was issued. Only digests are kept, never the codes. MOCK digest (FNV-1a), not real password
 * security: the backend will hash codes properly.
 */
export const BACKUP_CODE_COUNT = 8;
export const BACKUP_CODE_YEARS = 5;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export interface BackupCodeState {
  /** Goes up every time a new set is issued; old sets stop matching. */
  generationId: number;
  codeDigests: string[];
  /** Consumed while codes were one-use; they stay dead. */
  usedDigests: string[];
  /** ISO instant the set was issued. */
  issuedAt: string;
}

// No 0/O or 1/I, so a code is easy to read aloud and type.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function digestBackupCode(accountKey: string, generationId: number, code: string): string {
  const text = `${accountKey}:${generationId}:${normalizeBackupCode(code)}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Eight different codes shaped like "4K7Q-9MZ2". `random` returns a number in [0, 1). */
export function generateBackupCodes(random: () => number = secureRandom): string[] {
  const codes = new Set<string>();
  while (codes.size < BACKUP_CODE_COUNT) {
    let code = "";
    for (let index = 0; index < 8; index++) {
      code += ALPHABET[Math.floor(random() * ALPHABET.length)];
    }
    codes.add(`${code.slice(0, 4)}-${code.slice(4)}`);
  }
  return [...codes];
}

function secureRandom(): number {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] / 2 ** 32;
}

/** A new set of codes. Every code of an earlier generation stops working. */
export function issueBackupCodes(
  accountKey: string,
  codes: string[],
  previous?: BackupCodeState,
  now: Date = new Date(),
): BackupCodeState {
  const generationId = (previous?.generationId ?? 0) + 1;
  return {
    generationId,
    codeDigests: codes.map((code) => digestBackupCode(accountKey, generationId, code)),
    usedDigests: [],
    issuedAt: now.toISOString(),
  };
}

/** A set where the first `used` codes were already consumed (for demo accounts). */
export function partlyUsed(state: BackupCodeState, used: number): BackupCodeState {
  return { ...state, usedDigests: state.codeDigests.slice(0, Math.max(0, used)) };
}

/** No codes at all: after an admin 2FA reset, until setup is done again. */
export function clearedBackupCodes(previous?: BackupCodeState): BackupCodeState {
  return {
    generationId: (previous?.generationId ?? 0) + 1,
    codeDigests: [],
    usedDigests: [],
    issuedAt: new Date(0).toISOString(),
  };
}

/** Five calendar years on in Dhaka; 29 February becomes 28 February. */
export function backupCodesExpireAt(state: BackupCodeState): Date {
  const local = new Date(Date.parse(state.issuedAt) + DHAKA_OFFSET_MS);
  const month = local.getUTCMonth();
  local.setUTCFullYear(local.getUTCFullYear() + BACKUP_CODE_YEARS);
  if (local.getUTCMonth() !== month) local.setUTCDate(0);
  return new Date(local.getTime() - DHAKA_OFFSET_MS);
}

export function backupCodesExpired(state: BackupCodeState, now: Date = new Date()): boolean {
  return now.getTime() >= backupCodesExpireAt(state).getTime();
}

/** The two expiry fields of the API; empty when there is no current set. */
export function backupCodeExpiry(state: BackupCodeState, now: Date = new Date()) {
  if (state.codeDigests.length === 0) return {};
  const local = new Date(backupCodesExpireAt(state).getTime() + DHAKA_OFFSET_MS);
  return {
    backupCodesExpireAt: `${local.toISOString().slice(0, 16)}+06:00`,
    backupCodesExpired: backupCodesExpired(state, now),
  };
}

export function backupCodesLeft(state: BackupCodeState, now: Date = new Date()): number {
  if (state.codeDigests.length === 0 || backupCodesExpired(state, now)) return 0;
  return state.codeDigests.filter((digest) => !state.usedDigests.includes(digest)).length;
}

/** True for a code of the current, unexpired set. Using it changes nothing. */
export function checkBackupCode(
  accountKey: string,
  state: BackupCodeState,
  code: string,
  now: Date = new Date(),
): boolean {
  if (!isBackupCodeFormat(code) || backupCodesExpired(state, now)) return false;
  const digest = digestBackupCode(accountKey, state.generationId, code);
  return state.codeDigests.includes(digest) && !state.usedDigests.includes(digest);
}
