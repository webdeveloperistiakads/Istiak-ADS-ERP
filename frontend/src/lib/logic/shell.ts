import type { AppNotification } from "@/types";

/** Marks the notifications a person has already opened as read. */
export function applyReadState(items: AppNotification[], readIds: string[]): AppNotification[] {
  return items.map((item) => ({ ...item, read: item.read || readIds.includes(item.id) }));
}

export function unreadCount(items: AppNotification[]): number {
  return items.filter((item) => !item.read).length;
}

/** IDs to remember after "Mark all read": the old ones plus everything listed now. */
export function readIdsAfterMarkAll(items: AppNotification[], readIds: string[]): string[] {
  return [...new Set([...readIds, ...items.map((item) => item.id)])];
}
