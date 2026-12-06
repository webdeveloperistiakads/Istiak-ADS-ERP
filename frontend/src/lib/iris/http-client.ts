import { ApiError } from "@/lib/api/types";
import { withRetry } from "@/lib/retry";
import {
  API_PREFIX,
  CSRF_HEADER,
  apiUrl,
  bootstrapCsrf,
  csrfToken,
  toApiError,
} from "@/lib/api/http/fetcher";
import { validateIrisMessage } from "./chat-logic";
import { flushIrisSse, parseIrisSseChunk } from "./sse";
import type {
  ConfirmTaskDraftsInput,
  DiscardTaskDraftsInput,
  IrisAttachment,
  IrisCapabilities,
  IrisClient,
  IrisConversation,
  IrisConversationSummary,
  IrisSendInput,
  IrisSendResult,
  IrisStreamEvent,
  IrisTaskDraftBatchPayload,
} from "./types";

function chatHeaders(json: boolean): Record<string, string> {
  // A multipart upload sets its own Content-Type, with the boundary.
  const headers: Record<string, string> = { Accept: "text/event-stream" };
  if (json) headers["Content-Type"] = "application/json";
  const token = csrfToken();
  if (token) headers[CSRF_HEADER] = token;
  return headers;
}

/** Attachment links come back as API paths; images and videos need the API host. */
const withUrl = (attachment: IrisAttachment): IrisAttachment => ({
  ...attachment,
  url: apiUrl(attachment.url),
});

/** Live Istiak AI client. It reuses the app's cookie/CSRF conventions and parses the SSE wire format. */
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
    const conversation = (await response.json()) as IrisConversation;
    return {
      ...conversation,
      // The API sends saved message ids as numbers; the UI treats ids as text.
      messages: conversation.messages.map((message) => ({
        ...message,
        id: String(message.id),
        ...(message.attachments ? { attachments: message.attachments.map(withUrl) } : {}),
      })),
    };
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

  async getCapabilities(): Promise<IrisCapabilities> {
    return withRetry(async () => {
      const response = await fetch(`${API_PREFIX}/assistant/capabilities`, {
        headers: { Accept: "application/json" },
        credentials: "include",
      });
      if (!response.ok) throw await toApiError(response);
      return (await response.json()) as IrisCapabilities;
    });
  }

  async uploadAttachment(file: File, onProgress?: (percent: number) => void): Promise<IrisAttachment> {
    if (!csrfToken()) await bootstrapCsrf();
    return new Promise<IrisAttachment>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_PREFIX}/assistant/attachments`, true);
      xhr.withCredentials = true;
      const token = csrfToken();
      if (token) xhr.setRequestHeader(CSRF_HEADER, token);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || "{}");
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress?.(100);
            resolve(withUrl(data as IrisAttachment));
            return;
          }
          const fileErr = data?.errors?.file?.[0] ?? data?.detail ?? data?.message;
          reject(new ApiError(String(fileErr || "Upload failed."), xhr.status, "upload_failed"));
        } catch {
          reject(new ApiError("Upload failed.", xhr.status, "upload_failed"));
        }
      };
      xhr.onerror = () => reject(new ApiError("Network error during upload.", 0, "network_error"));
      const form = new FormData();
      form.append("file", file);
      xhr.send(form);
    });
  }

  async sendMessage(input: IrisSendInput): Promise<IrisSendResult> {
    const hasAttachments = Boolean(input.attachmentIds?.length);
    const audio = input.audio;
    if (!hasAttachments && !audio) {
      const issue = validateIrisMessage(input.message);
      if (issue) throw new Error(issue === "empty" ? "Write a message first." : "Use at most 2000 characters.");
    } else if (input.message.trim().length > 2000) {
      throw new Error("Use at most 2000 characters.");
    }
    if (!csrfToken()) await bootstrapCsrf();

    const payload = {
      message: input.message.trim(),
      ...(hasAttachments ? { attachmentIds: input.attachmentIds } : {}),
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    };
    const body = () => {
      if (!audio) return JSON.stringify(payload);
      const form = new FormData();
      const kind = /mp4|m4a/.test(audio.type) ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
      form.append("audio", audio, `voice-note.${kind}`);
      if (input.conversationId) form.append("conversationId", input.conversationId);
      return form;
    };
    const send = () =>
      fetch(`${API_PREFIX}/assistant/chat`, {
        method: "POST",
        headers: chatHeaders(!audio),
        credentials: "include",
        body: body(),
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
    if (!response.body) throw new ApiError("No answer stream from Istiak AI.", response.status, "stream");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    let joined = "";
    let done: IrisSendResult | undefined;

    const handle = (event: IrisStreamEvent) => {
      if (typeof event.status === "string" && event.status) input.onStatus?.(event.status);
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

  async getTaskDraftBatch(id: string): Promise<IrisTaskDraftBatchPayload | null> {
    const response = await fetch(`${API_PREFIX}/iris/task-drafts/${encodeURIComponent(id)}`, {
      headers: { Accept: "application/json" },
      credentials: "include",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as IrisTaskDraftBatchPayload;
  }

  async confirmTaskDrafts(input: ConfirmTaskDraftsInput): Promise<{ createdTasks: unknown[] }> {
    if (!csrfToken()) await bootstrapCsrf();
    const send = () =>
      fetch(`${API_PREFIX}/iris/task-drafts/${encodeURIComponent(input.batchId)}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json", [CSRF_HEADER]: csrfToken() ?? "" },
        credentials: "include",
        body: JSON.stringify({ drafts: input.drafts }),
      });
    let response = await send();
    if (response.status === 419) {
      await bootstrapCsrf();
      response = await send();
    }
    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as { createdTasks: unknown[] };
  }

  async discardTaskDrafts(input: DiscardTaskDraftsInput): Promise<{ ok: boolean }> {
    if (!csrfToken()) await bootstrapCsrf();
    const send = () =>
      fetch(`${API_PREFIX}/iris/task-drafts/${encodeURIComponent(input.batchId)}/discard`, {
        method: "POST",
        headers: { "Content-Type": "application/json", [CSRF_HEADER]: csrfToken() ?? "" },
        credentials: "include",
        body: JSON.stringify(input.index !== undefined ? { index: input.index } : {}),
      });
    let response = await send();
    if (response.status === 419) {
      await bootstrapCsrf();
      response = await send();
    }
    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as { ok: boolean };
  }
}
