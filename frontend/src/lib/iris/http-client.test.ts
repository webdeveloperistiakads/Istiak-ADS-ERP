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
        { id: 2, role: "assistant", content: "Iris is offline right now", attachments: [] },
      ],
    });
    const saved = await new HttpIrisClient().getConversation("c");
    expect(saved?.messages.map((message) => message.id)).toEqual(["1", "2"]);
  });

  it("reports a failed capability check instead of claiming images are unsupported", async () => {
    reply({ message: "boom" }, 500);
    await expect(new HttpIrisClient().getCapabilities()).rejects.toThrow();
  });
});
