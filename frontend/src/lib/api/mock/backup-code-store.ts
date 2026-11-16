import {
  BACKUP_CODE_COUNT,
  backupCodesLeft,
  type BackupCodeState,
  clearedBackupCodes,
  consumeBackupCode,
  generateBackupCodes,
  issueBackupCodes,
  partlyUsed,
} from "@/lib/auth/backup-codes";
import { initialAdmin } from "./data/admin-c";
import { backupCodes as demoCodes } from "./data/auth";
import { readPhase8, writePhase8 } from "./phase8-store";

/**
 * MOCK ONLY. Backup-code state per account, keyed by employee ID (or the
 * username for the admin). Only digests are stored. Until an account gets its
 * own set, it starts with the eight fixed demo codes, some already used so
 * the counts match the demo data ("1 of 8 left" for one employee).
 */

function seedState(accountKey: string): BackupCodeState {
  const fixture = initialAdmin().security.find((item) => item.employeeId === accountKey);
  const left = Math.min(BACKUP_CODE_COUNT, fixture?.backupCodesLeft ?? BACKUP_CODE_COUNT);
  if (left === 0) return clearedBackupCodes();
  return partlyUsed(issueBackupCodes(accountKey, demoCodes), BACKUP_CODE_COUNT - left);
}

function stateOf(accountKey: string): BackupCodeState {
  return readPhase8().backupCodes[accountKey] ?? seedState(accountKey);
}

function save(accountKey: string, state: BackupCodeState) {
  const data = readPhase8();
  data.backupCodes[accountKey] = state;
  writePhase8(data);
}

export function codesLeft(accountKey: string): number {
  return backupCodesLeft(stateOf(accountKey));
}

/** Signs in with a backup code: true once, false for a used, old or unknown code. */
export function spendBackupCode(accountKey: string, code: string): boolean {
  const next = consumeBackupCode(accountKey, stateOf(accountKey), code);
  if (!next) return false;
  save(accountKey, next);
  return true;
}

/** After authenticator setup: the eight codes shown on the Backup codes step. */
export function issueSetupCodes(accountKey: string): string[] {
  save(accountKey, issueBackupCodes(accountKey, demoCodes, stateOf(accountKey)));
  return [...demoCodes];
}

/** "Regenerate codes": eight new random codes, returned once; the old set stops working. */
export function regenerateCodes(accountKey: string): string[] {
  const codes = generateBackupCodes();
  save(accountKey, issueBackupCodes(accountKey, codes, stateOf(accountKey)));
  return codes;
}

/** Admin 2FA reset: no code works until the employee sets up 2FA again. */
export function clearCodes(accountKey: string) {
  save(accountKey, clearedBackupCodes(stateOf(accountKey)));
}
