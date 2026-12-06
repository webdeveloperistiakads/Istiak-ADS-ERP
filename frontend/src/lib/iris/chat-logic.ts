import type { IrisAttachment, IrisConversationSummary, IrisMessage, IrisSendResult } from "./types";

export const IRIS_MAX_MESSAGE_CHARS = 2000;
export const IRIS_STREAMING_ID = "iris-streaming";

export type IrisMessageIssue = "empty" | "tooLong" | null;

/** Shared validation for both Istiak AI clients; the backend repeats these limits. */
export function validateIrisMessage(raw: string): IrisMessageIssue {
  const text = raw.trim();
  if (!text) return "empty";
  if (text.length > IRIS_MAX_MESSAGE_CHARS) return "tooLong";
  return null;
}

export function cleanIrisMessage(raw: string): string {
  return raw.trim();
}

/** Whole words with their trailing space, matching the backend's word stream. */
export function splitIrisWords(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [];
}

export function irisTitle(message: string): string {
  const clean = cleanIrisMessage(message).replace(/\s+/g, " ");
  if (clean.length <= 40) return clean;
  const prefix = clean.slice(0, 37);
  const lastSpace = prefix.lastIndexOf(" ");
  return `${lastSpace > 20 ? prefix.slice(0, lastSpace) : prefix}...`;
}

/** Adds the optimistic user message and an empty assistant bubble. */
export function beginIrisReply(
  messages: IrisMessage[],
  question: string,
  at = new Date(),
  attachments?: IrisAttachment[],
): IrisMessage[] {
  return [
    ...messages,
    {
      id: `user-${at.getTime()}-${messages.length}`,
      role: "user",
      content: cleanIrisMessage(question),
      ...(attachments?.length ? { attachments } : {}),
      createdAt: at.toISOString(),
    },
    {
      id: IRIS_STREAMING_ID,
      role: "assistant",
      content: "",
      createdAt: at.toISOString(),
      streaming: true,
    },
  ];
}

/** Appends one streamed token to the in-progress assistant bubble. */
export function applyIrisToken(messages: IrisMessage[], token: string): IrisMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    if (message.id !== IRIS_STREAMING_ID || !message.streaming) return message;
    changed = true;
    return { ...message, content: message.content + token };
  });
  return changed ? next : messages;
}

/** Shows what Istiak AI is doing (looking up data) until the first answer word arrives. */
export function applyIrisStatus(messages: IrisMessage[], status: string): IrisMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    if (message.id !== IRIS_STREAMING_ID || !message.streaming) return message;
    changed = true;
    return { ...message, status };
  });
  return changed ? next : messages;
}

/** Stops the thinking state and replaces the temporary id with the saved message id. */
export function finishIrisReply(messages: IrisMessage[], result: IrisSendResult): IrisMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    if (message.id !== IRIS_STREAMING_ID) return message;
    changed = true;
    return {
      ...message,
      id:
        result.messageId === undefined
          ? `assistant-${result.conversationId}`
          : `assistant-${result.messageId}`,
      content: result.text.trim(),
      streaming: false,
    };
  });
  return changed ? next : messages;
}

/** Shows a failed stream as a plain error bubble instead of an endless spinner. */
export function failIrisReply(messages: IrisMessage[], message: string): IrisMessage[] {
  let changed = false;
  const next = messages.map((row) => {
    if (row.id !== IRIS_STREAMING_ID) return row;
    changed = true;
    return { ...row, id: `failed-${row.createdAt ?? Date.now()}`, content: message, streaming: false };
  });
  return changed ? next : messages;
}

/** Conversation titles/last messages come from the API; keep a compact copy for lists. */
export function irisSummaries(conversations: IrisConversationSummary[]): IrisConversationSummary[] {
  return conversations
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(({ id, title, updatedAt, lastMessage, messageCount }) => ({
      id,
      title,
      createdAt: "",
      updatedAt,
      lastMessage,
      messageCount,
    }));
}

/** New chats are local until the first answer returns a server conversation id. */
export function upsertIrisSummary(
  conversations: IrisConversationSummary[],
  result: IrisSendResult,
  question: string,
): IrisConversationSummary[] {
  const now = new Date().toISOString();
  const existing = conversations.some((row) => row.id === result.conversationId);
  const summary: IrisConversationSummary = {
    id: result.conversationId,
    title: existing
      ? (conversations.find((row) => row.id === result.conversationId)?.title ?? irisTitle(question))
      : irisTitle(question),
    createdAt: existing
      ? (conversations.find((row) => row.id === result.conversationId)?.createdAt ?? now)
      : now,
    updatedAt: now,
    messageCount: existing
      ? (conversations.find((row) => row.id === result.conversationId)?.messageCount ?? 0) + 2
      : 2,
    lastMessage: result.text.slice(0, 160),
  };
  return irisSummaries([summary, ...conversations.filter((row) => row.id !== result.conversationId)]);
}
