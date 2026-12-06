// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IrisChat } from "./iris-chat";
import { ChatBody, MessageBubble, parseTaskDrafts } from "./chat-body";
import type { IrisConversationSummary, IrisMessage } from "@/lib/iris/types";

const client = vi.hoisted(() => ({
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  updateConversation: vi.fn(),
  deleteConversation: vi.fn(),
  sendMessage: vi.fn(),
  getCapabilities: vi.fn(),
  uploadAttachment: vi.fn(),
}));
vi.mock("@/lib/iris/client", () => ({ irisClient: client }));
vi.mock("@/lib/auth/session", () => ({ useSession: () => ({ data: { fullName: "Test Admin" } }) }));
const rows: IrisConversationSummary[] = ["Alpha", "Beta", "Gamma"].map((title, i) => ({
  id: String(i),
  title,
  pinned: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  messageCount: 2,
  lastMessage: "Preview",
}));
beforeEach(() => {
  vi.resetAllMocks();
  client.listConversations.mockResolvedValue(rows);
  client.getConversation.mockImplementation(async (id) => ({
    ...rows.find((row) => row.id === id),
    messages: [{ id: "m", role: "assistant", content: "A saved answer" }],
  }));
  client.updateConversation.mockImplementation(async (id, patch) => ({
    ...rows.find((row) => row.id === id),
    ...patch,
  }));
  client.deleteConversation.mockResolvedValue(undefined);
  client.getCapabilities.mockResolvedValue({
    images: true,
    videos: false,
    maxImageMb: 10,
    maxVideoMb: 100,
    maxVideoSeconds: 180,
    maxAttachments: 4,
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    setTimeout(() => callback(0), 0),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
/** Clicks one of a history row's hover buttons (Rename / Pin / Unpin / Delete). */
async function rowAction(kind: "Rename" | "Pin" | "Unpin" | "Delete", title = "Alpha") {
  const user = userEvent.setup();
  await screen.findByRole("button", { name: `${kind} chat: ${title}` });
  await user.click(screen.getByRole("button", { name: `${kind} chat: ${title}` }));
  return user;
}

describe("history flows", () => {
  it("filters chats instantly by title", async () => {
    render(<IrisChat role="admin" />);
    await screen.findByRole("button", { name: "Alpha" });
    fireEvent.change(screen.getByRole("textbox", { name: "Search chats" }), { target: { value: "bEt" } });
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull();
    expect(screen.getByRole("button", { name: "Beta" })).toBeTruthy();
  });
  it("renames in place, prevents empty save and supports Escape", async () => {
    render(<IrisChat role="admin" />);
    const user = await rowAction("Rename");
    const input = screen.getByRole("textbox", { name: "Chat title" });
    await user.clear(input);
    await user.keyboard("{Enter}");
    expect(client.updateConversation).not.toHaveBeenCalled();
    await user.type(input, "New title{Enter}");
    await screen.findByRole("button", { name: "New title" });
    expect(client.updateConversation).toHaveBeenCalledWith("0", { title: "New title" });
    await user.click(screen.getByRole("button", { name: "Rename chat: New title" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: "Chat title" })).toBeNull();
  });
  it("rolls back an optimistic rename on server error", async () => {
    let refuse!: (error: Error) => void;
    client.updateConversation.mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    render(<IrisChat role="admin" />);
    const user = await rowAction("Rename");
    const input = screen.getByRole("textbox", { name: "Chat title" });
    await user.clear(input);
    await user.type(input, "Optimistic{Enter}");
    expect(screen.getByRole("button", { name: "Optimistic" })).toBeTruthy();
    refuse(new Error("Refused"));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Alpha" })).toBeTruthy();
  });
  it("pins and unpins immediately", async () => {
    render(<IrisChat role="admin" />);
    const user = await rowAction("Pin");
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Pinned" })).getByText("Alpha")).toBeTruthy(),
    );
    await user.click(screen.getByRole("button", { name: "Unpin chat: Alpha" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull());
  });
  it("rolls back a refused pin", async () => {
    client.updateConversation.mockRejectedValue(new Error("Refused"));
    render(<IrisChat role="admin" />);
    const user = await rowAction("Pin");
    await screen.findByRole("alert");
    expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
  });
  it("confirms delete and resets the open conversation", async () => {
    render(<IrisChat role="admin" />);
    await screen.findByRole("button", { name: "Alpha" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Alpha" }));
    await screen.findByText("A saved answer");
    await rowAction("Delete");
    expect(client.deleteConversation).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete chat" }));
    await screen.findByRole("heading", { name: "Hi Test, what would you like to know?" });
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull();
    expect(client.deleteConversation).toHaveBeenCalledWith("0");
  });
  it("restores the row and open messages after refused deletion", async () => {
    client.deleteConversation.mockRejectedValue(new Error("Refused"));
    render(<IrisChat role="admin" />);
    await screen.findByRole("button", { name: "Alpha" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Alpha" }));
    await screen.findByText("A saved answer");
    await rowAction("Delete");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete chat" }));
    await screen.findByRole("alert");
    expect(screen.getAllByRole("button", { name: "Alpha" }).length).toBeGreaterThan(0);
    expect(screen.getByText("A saved answer")).toBeTruthy();
  });
});

const answer: IrisMessage = {
  id: "a",
  role: "assistant",
  content: "Hello",
  createdAt: new Date().toISOString(),
};
function bodyProps() {
  return {
    role: "admin" as const,
    firstName: "Test",
    messages: [answer],
    busy: false,
    locked: false,
    listening: false,
    draft: "Question",
    inputId: "test-input",
    onDraftChange: vi.fn(),
    onSend: vi.fn(),
    onTranscript: vi.fn(),
    onVoiceNote: vi.fn(),
    onListeningChange: vi.fn(),
    onStop: vi.fn(),
  };
}
it("Enter sends, Shift+Enter and IME composition do not", () => {
  const props = bodyProps();
  render(<ChatBody {...props} />);
  const input = screen.getByRole("textbox");
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(props.onSend).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(props.onSend).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(props.onSend).toHaveBeenCalledWith("Question");
});
it("follows messages only near the bottom and offers a jump button when scrolled up", async () => {
  const props = bodyProps();
  const view = render(<ChatBody {...props} />);
  const node = screen.getByTestId("message-scroll");
  Object.defineProperties(node, {
    scrollHeight: { configurable: true, value: 1200 },
    clientHeight: { value: 300 },
  });
  await waitFor(() => expect(node.scrollTop).toBe(1200));
  node.scrollTop = 100;
  fireEvent.scroll(node);
  view.rerender(<ChatBody {...props} messages={[{ ...answer, content: "New words" }]} />);
  await screen.findByRole("button", { name: "Jump to latest" });
  expect(node.scrollTop).toBe(100);
  fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
  expect(node.scrollTop).toBe(1200);
});
it("renders Markdown and Bangla safely without raw HTML", () => {
  const { container } = render(
    <MessageBubble
      message={{
        ...answer,
        content:
          "**বাংলা**\n\n- Item\n\n1. First\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\ncode()\n```\n<script>alert('x')</script>",
      }}
    />,
  );
  expect(container.querySelector("strong")?.textContent).toBe("বাংলা");
  expect(container.querySelector("ul")).toBeTruthy();
  expect(container.querySelector("ol")).toBeTruthy();
  expect(container.querySelector("table")).toBeTruthy();
  expect(container.querySelector("pre code")).toBeTruthy();
  expect(container.querySelector("script")).toBeNull();
});
it("Stop aborts the stream and a follow-up preserves the partial answer", async () => {
  client.sendMessage
    .mockImplementationOnce((input) => {
      input.onConversation("0");
      input.onToken("Partial answer");
      return new Promise((_, reject) =>
        input.signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError"))),
      );
    })
    .mockImplementationOnce(async (input) => {
      input.onToken("Second answer");
      return { conversationId: "0", text: "Second answer", messageId: 99 };
    });
  render(<IrisChat role="admin" />);
  await screen.findByRole("button", { name: "Alpha" });
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Message Istiak AI" }), "Question{Enter}");
  await screen.findByText("Partial answer");
  await user.click(screen.getByRole("button", { name: "Stop" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
  await user.type(screen.getByRole("textbox", { name: "Message Istiak AI" }), "Follow up{Enter}");
  await screen.findByText("Second answer");
  expect(screen.getByText("Partial answer")).toBeTruthy();
});
it("Escape cancels a mobile rename without closing the Chats drawer", async () => {
  render(<IrisChat role="admin" />);
  await screen.findByRole("button", { name: "Alpha" });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Chats" }));
  const drawer = screen.getByRole("dialog", { name: "Chats" });
  await user.click(within(drawer).getByRole("button", { name: "Rename chat: Alpha" }));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog", { name: "Chats" })).toBeTruthy();
  expect(within(drawer).queryByRole("textbox", { name: "Chat title" })).toBeNull();
});

it("parseTaskDrafts normalizes snake_case backend payloads", () => {
  const parsed = parseTaskDrafts(
    JSON.stringify({
      type: "task_drafts",
      message: "I prepared 1 task.",
      draft_batch_id: "batch-123",
      drafts: [
        {
          index: 0,
          original_text: "fix bug",
          improved_title: "Fix login bug",
          improved_description: "Resolve session error",
          estimated_minutes: 180,
          estimate_reason: "~3h of work",
          priority: "high",
          assignees: [{ id: 5, name: "Demo Employee" }],
          unresolved_mentions: [{ text: "Karim", candidates: [] }],
          status: "open",
        },
      ],
      refused: [{ original_text: "for admin", reason: "Employees can only assign to self." }],
    }),
  );
  expect(parsed).not.toBeNull();
  expect(parsed?.draftBatchId).toBe("batch-123");
  expect(parsed?.drafts[0]).toMatchObject({
    originalText: "fix bug",
    improvedTitle: "Fix login bug",
    improvedDescription: "Resolve session error",
    estimatedMinutes: 180,
    estimateReason: "~3h of work",
    priority: "high",
  });
  expect(parsed?.drafts[0].unresolvedMentions).toEqual([{ text: "Karim", candidates: [] }]);
  expect(parsed?.refused).toEqual([
    { text: "for admin", reason: "Employees can only assign to self." },
  ]);
});

it("shows Retry button on offline/error reply and resends last message", async () => {
  client.sendMessage
    .mockRejectedValueOnce(new Error("Istiak AI is offline right now"))
    .mockImplementationOnce(async (input) => {
      input.onToken("Recovered answer");
      return { conversationId: "0", text: "Recovered answer", messageId: 101 };
    });
  render(<IrisChat role="admin" />);
  await screen.findByRole("button", { name: "Alpha" });
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Message Istiak AI" }), "Check status{Enter}");
  const retryBtn = await screen.findByRole("button", { name: "Retry" });
  await user.click(retryBtn);
  await screen.findByText("Recovered answer");
  expect(client.sendMessage).toHaveBeenCalledTimes(2);
});

describe("honest AI status", () => {
  it.each([
    "This is taking longer than usual and did not finish. Please press Retry.",
    "Too many requests right now. Please wait a few seconds and press Retry.",
    "Istiak AI is temporarily unavailable. Please press Retry.",
    "Istiak AI এখন অফলাইনে আছে",
  ])("offers Retry for: %s", (text) => {
    const messages = [
      { id: "u1", role: "user", content: "hello" },
      { id: "a1", role: "assistant", content: text },
    ] as IrisMessage[];
    render(<ChatBody {...bodyProps()} messages={messages} onRetryLast={() => {}} />);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("colours the header dot by the server status", async () => {
    client.getCapabilities.mockResolvedValue({
      images: false,
      videos: false,
      maxImageMb: 10,
      maxVideoMb: 100,
      maxVideoSeconds: 60,
      maxAttachments: 3,
      aiStatus: "amber" as const,
    });
    const { container } = render(<IrisChat role="admin" />);
    await waitFor(() => expect(container.querySelector('[data-status="amber"]')).toBeTruthy());
  });
});

describe("saved chats", () => {
  it("renders messages whose ids arrive as numbers without throwing", () => {
    const messages = [
      { id: 41, role: "user", content: "hello" },
      { id: 42, role: "assistant", content: "An old saved answer" },
    ] as unknown as IrisMessage[];
    render(<ChatBody {...bodyProps()} messages={messages} onRetryLast={() => {}} />);
    expect(screen.getByText("An old saved answer")).toBeTruthy();
  });

  const saved = (id: string, text: string) => ({
    ...rows.find((row) => row.id === id)!,
    messages: [{ id: `m${id}`, role: "assistant" as const, content: text }],
  });
  const open = async (name: string) => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name }));
    return user;
  };

  it("keeps the sidebar usable after a load failure and retries inside the pane", async () => {
    client.getConversation.mockRejectedValueOnce(new Error("500"));
    render(<IrisChat role="admin" />);
    const user = await open("Alpha");
    const pane = screen.getByRole("region", { name: "Istiak AI chat" });
    expect((await within(pane).findByRole("alert")).textContent).toContain("couldn't be loaded");
    expect(screen.queryByRole("textbox", { name: "Message Istiak AI" })).toBeNull();
    expect(screen.getByRole("button", { name: "Beta" }).hasAttribute("disabled")).toBe(false);
    await user.click(within(pane).getByRole("button", { name: "Retry" }));
    await within(pane).findByText("A saved answer");
    expect(within(pane).queryByRole("alert")).toBeNull();
  });

  it("lets another chat be chosen after a failure and shows its title and messages", async () => {
    client.getConversation.mockImplementation(async (id: string) => {
      if (id === "0") throw new Error("500");
      return saved(id, "Beta answer");
    });
    render(<IrisChat role="admin" />);
    const user = await open("Alpha");
    const pane = screen.getByRole("region", { name: "Istiak AI chat" });
    await within(pane).findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Beta" }));
    await within(pane).findByText("Beta answer");
    expect(within(pane).getByText("Beta")).toBeTruthy();
  });

  it("ignores a slow reply for a chat that is no longer selected", async () => {
    let finish!: (value: unknown) => void;
    client.getConversation.mockImplementation((id: string) =>
      id === "0"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve(saved(id, "Beta answer")),
    );
    render(<IrisChat role="admin" />);
    const user = await open("Alpha");
    await user.click(screen.getByRole("button", { name: "Beta" }));
    await screen.findByText("Beta answer");
    await act(async () => finish(saved("0", "Late Alpha answer")));
    expect(screen.queryByText("Late Alpha answer")).toBeNull();
    expect(screen.getByText("Beta answer")).toBeTruthy();
  });

  it("contains a rendering error inside the chat pane", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    client.getConversation.mockResolvedValue({ ...rows[0], messages: [null] });
    render(<IrisChat role="admin" />);
    await open("Alpha");
    const pane = screen.getByRole("region", { name: "Istiak AI chat" });
    await within(pane).findByRole("alert");
    expect(screen.getByRole("button", { name: "Beta" })).toBeTruthy();
  });

  it("retries the question of a reopened offline chat", async () => {
    client.getConversation.mockResolvedValue({
      ...rows[0],
      messages: [
        { id: "1", role: "user", content: "Tell me the user manual" },
        { id: "2", role: "assistant", content: "Istiak AI is offline right now" },
      ],
    });
    client.sendMessage.mockResolvedValue({ conversationId: "0", text: "Here it is", messageId: 4 });
    render(<IrisChat role="admin" />);
    const user = await open("Alpha");
    await user.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByText("Here it is");
    expect(client.sendMessage.mock.calls[0][0]).toMatchObject({
      message: "Tell me the user manual",
      conversationId: "0",
    });
  });
});

describe("attachment availability", () => {
  it("offers attaching when the server supports images", async () => {
    render(<IrisChat role="admin" />);
    const button = await screen.findByRole("button", { name: "Attach image or video" });
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("says why attaching is unavailable instead of hiding it", async () => {
    client.getCapabilities.mockResolvedValue({ images: false, videos: false });
    render(<IrisChat role="admin" />);
    const button = await screen.findByRole("button", { name: "Attach image or video (unavailable)" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Image attachments aren't available on this server.")).toBeTruthy();
    fireEvent.paste(screen.getByRole("textbox", { name: "Message Istiak AI" }), {
      clipboardData: { files: [new File(["x"], "a.png", { type: "image/png" })] },
    });
    expect((await screen.findByRole("alert")).textContent).toContain("aren't available");
    expect(client.uploadAttachment).not.toHaveBeenCalled();
  });

  it("distinguishes a failed capability check", async () => {
    client.getCapabilities.mockRejectedValue(new Error("500"));
    render(<IrisChat role="admin" />);
    expect(await screen.findByText(/Couldn't check image support/)).toBeTruthy();
  });
});

it("keeps New chat and the chat list usable while a reply is being written", async () => {
  let finish!: (value: unknown) => void;
  client.sendMessage.mockImplementationOnce((input) => {
    input.onConversation("0");
    input.onToken("Half an answer");
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  render(<IrisChat role="admin" />);
  await screen.findByRole("button", { name: "Alpha" });
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Message Istiak AI" }), "Long question{Enter}");
  await screen.findByText("Half an answer");

  const fresh = screen.getByRole("button", { name: "New chat" });
  expect(fresh.hasAttribute("disabled")).toBe(false);
  await user.click(fresh);
  await screen.findByRole("heading", { name: "Hi Test, what would you like to know?" });
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();

  // The reply finishes in the background without touching the new chat.
  finish({ conversationId: "0", text: "Half an answer, finished", messageId: 5 });
  await waitFor(() => expect(client.listConversations.mock.calls.length).toBeGreaterThan(1));
  expect(screen.queryByText("Half an answer, finished")).toBeNull();

  // Going back to the chat shows its saved answer.
  await user.click(screen.getByRole("button", { name: "Alpha" }));
  await screen.findByText("A saved answer");
});
