import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpIrisClient } from "./http-client";

const reply = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
afterEach(() => vi.unstubAllGlobals());

describe("saved conversation history", () => {
  it("turns the API's numeric message ids into text", async () => {
    reply({
      id: "c",
      title: "Tell me the user manual",
      messages: [
        { id: 1, role: "user", content: "Tell me the user manual", attachments: [] },
        { id: 2, role: "assistant", content: "Istiak AI is offline right now", attachments: [] },
      ],
    });
    const saved = await new HttpIrisClient().getConversation("c");
    expect(saved?.messages.map((message) => message.id)).toEqual(["1", "2"]);
  });

  it("reports a failed capability check instead of claiming images are unsupported", async () => {
    vi.useFakeTimers();
    reply({ message: "boom" }, 500); // a server error is retried a few times, then reported
    const outcome = expect(new HttpIrisClient().getCapabilities()).rejects.toThrow();
    await vi.runAllTimersAsync();
    await outcome;
    vi.useRealTimers();
  });
});

describe("voice notes", () => {
  it("sends the recording itself as multipart, with no typed message or language", async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("csrf")) return new Response(JSON.stringify({ csrfToken: "test-token" }));
        calls.push(init ?? {});
        const done = { done: true, conversationId: "c", text: "ok" };
        return new Response(`data: ${JSON.stringify(done)}\n\n`);
      }),
    );
    const audio = new Blob(["sound"], { type: "audio/webm;codecs=opus" });
    await new HttpIrisClient().sendMessage({
      role: "admin",
      message: "Voice note",
      conversationId: "c",
      audio,
      onToken: () => {},
    });
    const sent = calls.at(-1)!;
    const form = sent.body as FormData;
    expect([...form.keys()]).toEqual(["audio", "conversationId"]);
    expect((form.get("audio") as File).name).toBe("voice-note.webm");
    expect(sent.headers).not.toHaveProperty("Content-Type");
  });
});
