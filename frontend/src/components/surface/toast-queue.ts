export type ToastTone = "success" | "danger" | "info";

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
}

export interface ToastItem extends ToastInput {
  id: number;
}

/** At most this many toasts on screen; the oldest goes first. */
export const MAX_TOASTS = 3;

/** How long each tone stays before closing itself (ms). Errors stay longer so they can be read. */
export const TOAST_DURATION: Record<ToastTone, number> = { success: 4000, info: 5000, danger: 8000 };

const sameMessage = (a: ToastInput, b: ToastInput) =>
  a.title === b.title &&
  (a.description ?? "") === (b.description ?? "") &&
  (a.tone ?? "info") === (b.tone ?? "info");

/**
 * Adds a toast. The same message again replaces the old one (new id, so its timer restarts)
 * instead of stacking, and only the newest MAX_TOASTS stay.
 */
export function enqueueToast(items: readonly ToastItem[], toast: ToastInput, id: number): ToastItem[] {
  const rest = items.filter((item) => !sameMessage(item, toast));
  return [...rest, { ...toast, id }].slice(-MAX_TOASTS);
}
