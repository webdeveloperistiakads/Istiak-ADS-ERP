/** 5 wrong attempts lock the account for 15 minutes. */
export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

export interface LockState {
  failures: number;
  /** Epoch milliseconds; set while the account is locked. */
  lockedUntil?: number;
}

export const initialLockState: LockState = { failures: 0 };

export function isLocked(state: LockState, now: number): boolean {
  return state.lockedUntil !== undefined && now < state.lockedUntil;
}

/** A lock that has run out is forgotten, so the person gets five fresh attempts. */
export function currentLockState(state: LockState, now: number): LockState {
  return state.lockedUntil !== undefined && now >= state.lockedUntil ? initialLockState : state;
}

export function attemptsLeft(state: LockState): number {
  return Math.max(0, MAX_ATTEMPTS - state.failures);
}

/** Records one wrong attempt; the fifth one starts the lock. */
export function registerFailure(state: LockState, now: number): LockState {
  const current = currentLockState(state, now);
  if (isLocked(current, now)) return current;
  const failures = current.failures + 1;
  return failures >= MAX_ATTEMPTS
    ? { failures, lockedUntil: now + LOCK_MINUTES * 60_000 }
    : { failures };
}

/** Whole minutes until the lock ends (rounded up), 0 when not locked. */
export function minutesUntilUnlock(state: LockState, now: number): number {
  return isLocked(state, now) ? Math.ceil((state.lockedUntil! - now) / 60_000) : 0;
}
