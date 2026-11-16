import { isBackupCodeFormat, normalizeBackupCode } from "./otp";

/**
 * Backup codes: eight per account, each usable once. Only digests are kept,
 * never the codes themselves. MOCK digest (FNV-1a), not real password
 * security: the backend will hash codes properly.
 */
export const BACKUP_CODE_COUNT = 8;

export interface BackupCodeState {
  /** Goes up every time a new set is issued; old sets stop matching. */
  generationId: number;
  codeDigests: string[];
  usedDigests: string[];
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
): BackupCodeState {
  const generationId = (previous?.generationId ?? 0) + 1;
  return {
    generationId,
    codeDigests: codes.map((code) => digestBackupCode(accountKey, generationId, code)),
    usedDigests: [],
  };
}

/** A set where the first `used` codes are already spent (for demo accounts). */
export function partlyUsed(state: BackupCodeState, used: number): BackupCodeState {
  return { ...state, usedDigests: state.codeDigests.slice(0, Math.max(0, used)) };
}

/** No codes at all: after an admin 2FA reset, until setup is done again. */
export function clearedBackupCodes(previous?: BackupCodeState): BackupCodeState {
  return { generationId: (previous?.generationId ?? 0) + 1, codeDigests: [], usedDigests: [] };
}

export function backupCodesLeft(state: BackupCodeState): number {
  return state.codeDigests.filter((digest) => !state.usedDigests.includes(digest)).length;
}

/**
 * Checks a code and spends it. Returns the new state when the code was valid
 * and unused, or null when it must be refused.
 */
export function consumeBackupCode(
  accountKey: string,
  state: BackupCodeState,
  code: string,
): BackupCodeState | null {
  if (!isBackupCodeFormat(code)) return null;
  const digest = digestBackupCode(accountKey, state.generationId, code);
  if (!state.codeDigests.includes(digest) || state.usedDigests.includes(digest)) return null;
  return { ...state, usedDigests: [...state.usedDigests, digest] };
}
