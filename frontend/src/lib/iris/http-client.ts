import { ApiError } from "@/lib/api/types";
import { API_PREFIX, bootstrapCsrf, toApiError } from "@/lib/api/http/fetcher";
import { validateIrisMessage } from "./chat-logic";
import { flushIrisSse, parseIrisSseChunk } from "./sse";
import type {
  IrisClient,
  IrisConversation,
  IrisConversationSummary,
  IrisSendInput,
  IrisSendResult,
  IrisStreamEvent,
} from "./types";

const CSRF_COOKIE = "XSRF-TOKEN";
const CSRF_HEADER = "X-XSRF-TOKEN";

function csrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const prefix = `${CSRF_COOKIE}=`;
  const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : undefined;
}

function chatHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "text/event-stream", "Content-Type": "application/json" };
  const token = csrfToken();
  if (token) headers[CSRF_HEADER] = token;
  return headers;
}

/** Live Iris client. It reuses the app's cookie/CSRF conventions and parses the SSE wire format. */
export class HttpIrisClient implements IrisClient {
  async listConversations(): Promise<IrisConversationSummary[]> {
    const response = await fetch(`${API_PREFIX}/assistant/conversations`, {
      headers: { Accept: "application/json" },
      credentials: "include",
    });
    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as IrisConversationSummary[];
  }

  async getConversation(id: string): Promise<IrisConversation | null> {
    const response = await fetch(`${API_PREFIX}/assistant/conversations/${encodeURIComponent(id)}`, {
      headers: { Accept: "application/json" },
      credentials: "include",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as IrisConversation;
  }

  async updateConversation(
    id: string,
    patch: { title?: string; pinned?: boolean },
  ): Promise<IrisConversationSummary> {
    if (!csrfToken()) await bootstrapCsrf();
    const send = () =>
      fetch(`${API_PREFIX}/assistant/conversations/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", [CSRF_HEADER]: csrfToken() ?? "" },
        credentials: "include",
        body: JSON.stringify(patch),
      });
    let response = await send();
    if (response.status === 419) {
      await bootstrapCsrf();
      response = await send();
    }
    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as IrisConversationSummary;
  }

  async deleteConversation(id: string): Promise<void> {
    if (!csrfToken()) await bootstrapCsrf();
    const send = () =>
      fetch(`${API_PREFIX}/assistant/conversations/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: csrfToken() ? { [CSRF_HEADER]: csrfToken() ?? "" } : {},
        credentials: "include",
      });
    let response = await send();
    if (response.status === 419) {
      await bootstrapCsrf();
      response = await send();
    }
    if (!response.ok) throw await toApiError(response);
  }

  async sendMessage(input: IrisSendInput): Promise<IrisSendResult> {
    const issue = validateIrisMessage(input.message);
    if (issue) throw new Error(issue === "empty" ? "Write a message first." : "Use at most 2000 characters.");
    if (!csrfToken()) await bootstrapCsrf();

    const payload = {
      message: input.message.trim(),
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    };
    const send = () =>
      fetch(`${API_PREFIX}/assistant/chat`, {
        method: "POST",
        headers: chatHeaders(),
        credentials: "include",
        body: JSON.stringify(payload),
        signal: input.signal,
      });
    let response = await send();
    if (response.status === 419) {
      await bootstrapCsrf();
      response = await send();
    }
    if (!response.ok) throw await toApiError(response);
    const conversationId = response.headers.get("X-Conversation-ID");
    if (conversationId) input.onConversation?.(conversationId);
    if (!response.body) throw new ApiError("No answer stream from Iris.", response.status, "stream");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    let joined = "";
    let done: IrisSendResult | undefined;

    const handle = (event: IrisStreamEvent) => {
      if (typeof event.delta === "string" && event.delta) {
        joined += event.delta;
        input.onToken(event.delta);
      }
      if (event.done && typeof event.conversationId === "string" && typeof event.text === "string") {
        done = {
          conversationId: event.conversationId,
          text: event.text,
          ...(typeof event.messageId === "number" ? { messageId: event.messageId } : {}),
        };
      }
    };

    try {
      for (;;) {
        const { done: closed, value } = await reader.read();
        if (closed) break;
        const parsed = parseIrisSseChunk(decoder.decode(value, { stream: true }), rest);
        rest = parsed.rest;
        parsed.events.forEach(handle);
      }
    } finally {
      reader.releaseLock();
    }
    flushIrisSse(rest).forEach(handle);
    if (done) return done;
    return { conversationId: input.conversationId ?? "", text: joined };
  }

  async voiceEnabled(): Promise<boolean> {
    try {
      const response = await fetch(`${API_PREFIX}/assistant/voice`, {
        headers: { Accept: "application/json" },
        credentials: "include",
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { enabled?: unknown };
      return body.enabled === true;
    } catch {
      return false;
    }
  }

  async transcribe(audio: Blob): Promise<string> {
    if (!csrfToken()) await bootstrapCsrf();
    const form = new FormData();
    form.append("audio", audio, "iris-recording.webm");
    const send = () => {
      const token = csrfToken();
      return fetch(`${API_PREFIX}/assistant/transcribe`, {
        method: "POST",
        headers: token ? { [CSRF_HEADER]: token } : {},
        credentials: "include",
        body: form,
      });
    };
    let response = await send();
    if (response.status === 419) {
      await bootstrapCsrf();
      response = await send();
    }
    if (!response.ok) throw await toApiError(response);
    const body = (await response.json()) as { text?: unknown };
    return typeof body.text === "string" ? body.text.trim() : "";
  }
}
