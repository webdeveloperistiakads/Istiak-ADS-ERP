import { describe, expect, it } from "vitest";
import { groupChats, nearChatBottom } from "./history";
import type { IrisConversationSummary } from "./types";
const now = new Date(2026, 10, 19, 12);
const row = (id: string, day: number, pinned = false): IrisConversationSummary => ({
  id,
  title: id,
  pinned,
  pinnedAt: pinned ? new Date(2026, 10, day).toISOString() : null,
  updatedAt: new Date(2026, 10, day, 2).toISOString(),
  createdAt: "",
  lastMessage: "",
  messageCount: 0,
});
describe("chat date groups", () => {
  it("groups calendar days, prioritizes pins, hides empty groups", () => {
    const groups = groupChats(
      [row("old", 1), row("today", 19), row("yesterday", 18), row("week", 12), row("pin", 1, true)],
      "",
      now,
    );
    expect(groups.map(([name]) => name)).toEqual([
      "Pinned",
      "Today",
      "Yesterday",
      "Previous 7 days",
      "Older",
    ]);
    expect(groupChats([row("old", 1)], "", now).map(([name]) => name)).toEqual(["Older"]);
  });
  it("sorts by most recent pin and message and searches titles case insensitively", () => {
    expect(
      groupChats([row("older pin", 1, true), row("new pin", 2, true)], " PIN ", now)[0][1].map((r) => r.id),
    ).toEqual(["new pin", "older pin"]);
    expect(groupChats([row("a", 19), row("b", 18)], "missing", now)).toEqual([]);
  });
  it("does not treat 24 hours ago as yesterday across calendar boundaries", () => {
    expect(groupChats([row("today", 19)], "", new Date(2026, 10, 19, 23))[0][0]).toBe("Today");
  });
  it("preserves reading position beyond the bottom threshold", () => {
    expect(nearChatBottom({ scrollTop: 650, scrollHeight: 1000, clientHeight: 300 })).toBe(true);
    expect(nearChatBottom({ scrollTop: 300, scrollHeight: 1000, clientHeight: 300 })).toBe(false);
  });
});
