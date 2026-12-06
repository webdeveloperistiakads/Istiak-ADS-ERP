import { describe, expect, it } from "vitest";
import {
  IRIS_MAX_MESSAGE_CHARS,
  applyIrisStatus,
  applyIrisToken,
  beginIrisReply,
  failIrisReply,
  finishIrisReply,
  irisSummaries,
  splitIrisWords,
  upsertIrisSummary,
  validateIrisMessage,
} from "./chat-logic";
import type { IrisConversationSummary } from "./types";

const summary = (id: string, updatedAt: string): IrisConversationSummary => ({
  id,
  title: `Chat ${id}`,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt,
  messageCount: 2,
  lastMessage: "Old answer",
});

describe("Istiak AI chat logic", () => {
  it("validates the same limits as the backend", () => {
    expect(validateIrisMessage("   ")).toBe("empty");
    expect(validateIrisMessage("x".repeat(IRIS_MAX_MESSAGE_CHARS + 1))).toBe("tooLong");
    expect(validateIrisMessage("  hello  ")).toBeNull();
  });

  it("splits answers into whole words with trailing spaces", () => {
    expect(splitIrisWords("Nova helps you.")).toEqual(["Nova ", "helps ", "you."]);
    expect(splitIrisWords("  ")).toEqual([]);
  });

  it("streams into the optimistic assistant bubble then finalizes it", () => {
    let messages = beginIrisReply([], "What is open?", new Date("2026-01-01T00:00:00.000Z"));
    expect(messages.map((row) => row.role)).toEqual(["user", "assistant"]);
    expect(messages[1]).toMatchObject({ streaming: true, content: "" });

    messages = applyIrisToken(messages, "Istiak AI ");
    messages = applyIrisToken(messages, "knows.");
    expect(messages[1].content).toBe("Istiak AI knows.");

    messages = finishIrisReply(messages, { conversationId: "c1", text: "Istiak AI knows.", messageId: 7 });
    expect(messages[1]).toMatchObject({ id: "assistant-7", content: "Istiak AI knows.", streaming: false });
  });

  it("shows what Istiak AI is looking up until the answer starts", () => {
    let messages = beginIrisReply([], "Who was absent?");
    messages = applyIrisStatus(messages, "Checking attendance for 2026-11-20…");
    expect(messages[1]).toMatchObject({ streaming: true, status: "Checking attendance for 2026-11-20…" });
    expect(applyIrisStatus(messages.map((row) => ({ ...row, streaming: false })), "x")[1].status).toBe(
      "Checking attendance for 2026-11-20…",
    );
  });

  it("turns a failed stream into an error bubble", () => {
    const messages = failIrisReply(beginIrisReply([], "Hi"), "Istiak AI is offline right now");
    expect(messages[1]).toMatchObject({ content: "Istiak AI is offline right now", streaming: false });
  });

  it("sorts past chats newest first without mutating the input", () => {
    const rows = [summary("a", "2026-01-01T00:00:00.000Z"), summary("b", "2026-02-01T00:00:00.000Z")];
    expect(irisSummaries(rows).map((row) => row.id)).toEqual(["b", "a"]);
    expect(rows[0].id).toBe("a");
  });

  it("adds a new chat and updates an existing one", () => {
    const rows = [summary("c1", "2026-01-01T00:00:00.000Z")];
    const added = upsertIrisSummary(rows, { conversationId: "c2", text: "New answer" }, "Second question");
    expect(added.map((row) => row.id)).toEqual(["c2", "c1"]);
    expect(added[0]).toMatchObject({ title: "Second question", messageCount: 2, lastMessage: "New answer" });

    const updated = upsertIrisSummary(
      added,
      { conversationId: "c2", text: "Later answer" },
      "Second question",
    );
    expect(updated).toHaveLength(2);
    expect(updated[0]).toMatchObject({ title: "Second question", messageCount: 4 });
  });
});

it("keeps a failed answer unchanged when the next answer completes", () => {
  const failed = failIrisReply(beginIrisReply([], "First"), "Failed answer");
  const next = finishIrisReply(beginIrisReply(failed, "Second"), {
    conversationId: "c",
    messageId: 8,
    text: "New answer",
  });
  expect(next[1].content).toBe("Failed answer");
  expect(next[3].content).toBe("New answer");
  expect(new Set(next.map((row) => row.id)).size).toBe(next.length);
});
