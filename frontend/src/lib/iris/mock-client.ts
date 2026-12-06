import type { UserRole } from "@/types";
import { cleanIrisMessage, irisTitle, splitIrisWords, validateIrisMessage } from "./chat-logic";
import type {
  IrisClient,
  IrisConversation,
  IrisConversationSummary,
  IrisSendInput,
  IrisSendResult,
  IrisTaskDraftBatchPayload,
} from "./types";

const BANGLA = /[\u0980-\u09FF]/;

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function summarize(conversation: IrisConversation): IrisConversationSummary {
  const { messages, ...summary } = conversation;
  void messages;
  return copy(summary);
}

/** Deterministic answers for the browser-only demo; never contacts an AI service. */
function mockAnswer(role: UserRole, question: string): string {
  const lower = question.toLowerCase();
  if (BANGLA.test(question)) {
    if (/কাজ|টাস্ক/.test(question)) {
      return "আমি শুধু পড়ার জন্য। ডেমো তথ্য অনুযায়ী আপনার কাজের তালিকা 'My Tasks' পৃষ্ঠায় আছে।";
    }
    return "আমি Istiak AI। আমি শুধু আপনার নিজের তথ্য সম্পর্কে উত্তর দিতে পারি এবং কোনো তথ্য পরিবর্তন করতে পারি না।";
  }
  if (/task|work/.test(lower)) {
    return role === "admin"
      ? "In demo data, open tasks are tracked on the Admin Tasks page. I can explain counts, but I cannot change tasks."
      : "Your own tasks are listed on My Tasks. I can summarize them, but I cannot create or edit them.";
  }
  if (/attendance|leave|overtime/.test(lower)) {
    return "Attendance and leave figures come from the demo workspace's recorded rows. I only read them and never mark attendance.";
  }
  if (/salary|point|report/.test(lower)) {
    return "Salary, points and reports are read-only in this demo. Open the matching page to see the source rows behind any answer.";
  }
  return "I can explain your own tasks, attendance, points, salary and reports. I am read-only and never change workspace data.";
}

export class MockIrisClient implements IrisClient {
  private conversations: IrisConversation[] = [];
  private sequence = 0;

  constructor(private readonly delayMs = 30) {}

  private wait(): Promise<void> {
    if (this.delayMs <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }

  async listConversations(): Promise<IrisConversationSummary[]> {
    return this.conversations
      .slice()
      .sort(
        (a, b) =>
          Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
          (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "") ||
          b.updatedAt.localeCompare(a.updatedAt),
      )
      .map(summarize);
  }

  async getConversation(id: string): Promise<IrisConversation | null> {
    const found = this.conversations.find((row) => row.id === id);
    return found ? copy(found) : null;
  }

  async updateConversation(
    id: string,
    patch: { title?: string; pinned?: boolean },
  ): Promise<IrisConversationSummary> {
    const row = this.conversations.find((chat) => chat.id === id);
    if (!row) throw new Error("Chat not found.");
    if (patch.title !== undefined && (!patch.title.trim() || patch.title.trim().length > 80))
      throw new Error("Use 1-80 characters.");
    if (patch.title !== undefined) row.title = patch.title.trim();
    if (patch.pinned !== undefined) {
      row.pinned = patch.pinned;
      row.pinnedAt = patch.pinned ? new Date().toISOString() : null;
    }
    return summarize(row);
  }

  async deleteConversation(id: string): Promise<void> {
    this.conversations = this.conversations.filter((row) => row.id !== id);
  }

  async sendMessage(input: IrisSendInput): Promise<IrisSendResult> {
    const issue = validateIrisMessage(input.message);
    if (issue) throw new Error(issue === "empty" ? "Write a message first." : "Use at most 2000 characters.");

    const question = cleanIrisMessage(input.message);
    const now = new Date().toISOString();
    let conversation = input.conversationId
      ? this.conversations.find((row) => row.id === input.conversationId)
      : undefined;
    if (!conversation) {
      this.sequence += 1;
      conversation = {
        id: `mock-iris-${this.sequence}`,
        title: irisTitle(question),
        pinned: false,
        pinnedAt: null,
        createdAt: now,
        updatedAt: now,
        messageCount: 0,
        lastMessage: "",
        messages: [],
      };
      this.conversations.unshift(conversation);
    }

    conversation.messages.push({
      id: `mock-user-${Date.now()}-${conversation.messages.length}`,
      role: "user",
      content: question,
      createdAt: now,
    });

    input.onConversation?.(conversation.id);
    const text = mockAnswer(input.role, question);
    for (const word of splitIrisWords(text)) {
      input.signal?.throwIfAborted();
      await this.wait();
      input.onToken(word);
    }

    this.sequence += 1;
    const messageId = this.sequence;
    conversation.messages.push({
      id: `mock-assistant-${messageId}`,
      role: "assistant",
      content: text,
      createdAt: new Date().toISOString(),
    });
    conversation.messageCount = conversation.messages.length;
    conversation.lastMessage = text.slice(0, 160);
    conversation.updatedAt = new Date().toISOString();

    return { conversationId: conversation.id, text, messageId };
  }

  async getTaskDraftBatch(): Promise<IrisTaskDraftBatchPayload | null> {
    return null;
  }

  async confirmTaskDrafts(): Promise<{ createdTasks: unknown[] }> {
    return { createdTasks: [] };
  }

  async discardTaskDrafts(): Promise<{ ok: boolean }> {
    return { ok: true };
  }
}
