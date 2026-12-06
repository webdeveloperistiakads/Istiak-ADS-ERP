import { describe, expect, it } from "vitest";
import { MockIrisClient } from "./mock-client";
import { splitIrisWords } from "./chat-logic";

describe("Mock Istiak AI client", () => {
  it("streams a deterministic answer and keeps it as a past chat", async () => {
    const client = new MockIrisClient(0);
    const tokens: string[] = [];
    const first = await client.sendMessage({
      role: "employee",
      message: "What tasks are mine?",
      onToken: (token) => tokens.push(token),
    });

    expect(first.conversationId).toMatch(/^mock-iris-/);
    expect(tokens.join("")).toContain("My Tasks");
    expect(tokens).toEqual(splitIrisWords(tokens.join("")));

    const detail = await client.getConversation(first.conversationId);
    expect(detail?.messages.map((row) => row.role)).toEqual(["user", "assistant"]);
    expect(detail?.messages[1].content).toBe(tokens.join(""));

    const rows = await client.listConversations();
    expect(rows).toHaveLength(1);
    expect(rows[0].messageCount).toBe(2);

    await client.deleteConversation(first.conversationId);
    expect(await client.listConversations()).toEqual([]);
  });

  it("answers Bangla questions in Bangla", async () => {
    const client = new MockIrisClient(0);
    const tokens: string[] = [];
    const result = await client.sendMessage({ role: "admin", message: "আমার কাজ", onToken: (t) => tokens.push(t) });
    expect(result.text).toMatch(/[\u0980-\u09FF]/);
  });
});
