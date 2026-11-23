import type { IrisConversationSummary } from "./types";

export const CHAT_GROUPS = ["Pinned", "Today", "Yesterday", "Previous 7 days", "Older"] as const;
export function groupChats(rows: IrisConversationSummary[], search = "", now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const week = new Date(today);
  week.setDate(today.getDate() - 7);
  const groups = new Map<string, IrisConversationSummary[]>(CHAT_GROUPS.map((name) => [name, []]));
  const sorted = [...rows].sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "") ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
  for (const row of sorted) {
    if (!row.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())) continue;
    const date = new Date(row.updatedAt);
    const group = row.pinned
      ? "Pinned"
      : date >= today
        ? "Today"
        : date >= yesterday
          ? "Yesterday"
          : date >= week
            ? "Previous 7 days"
            : "Older";
    groups.get(group)!.push(row);
  }
  return [...groups].filter(([, chats]) => chats.length);
}

export function nearChatBottom(node: { scrollHeight: number; scrollTop: number; clientHeight: number }) {
  return node.scrollHeight - node.scrollTop - node.clientHeight < 80;
}
export function sendsOnEnter(key: string, shift: boolean, composing: boolean) {
  return key === "Enter" && !shift && !composing;
}
