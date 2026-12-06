import { apiMode } from "@/lib/api/mode";
import { ApiError } from "@/lib/api/types";
import { withRetry } from "@/lib/retry";
import {
  API_PREFIX,
  CSRF_HEADER,
  bootstrapCsrf,
  csrfToken,
  toApiError,
} from "@/lib/api/http/fetcher";

/**
 * The server's voice engine, and Whisper transcription when the server runs that engine.
 * Separate from the Istiak AI chat client so any text field can reuse speech-to-text.
 */
/** "gemini": the host sends the recording itself. "whisper": the server turns it into text. */
export type VoiceProvider = "gemini" | "whisper";

export interface Transcriber {
  /** Which voice engine the server offers, or null when voice is off. Never throws. */
  available(): Promise<VoiceProvider | null>;
  /** The server detects the spoken language itself. */
  transcribe(audio: Blob, signal?: AbortSignal): Promise<string>;
}

export class HttpTranscriber implements Transcriber {
  async available(): Promise<VoiceProvider | null> {
    try {
      // A server that is restarting for a moment must not leave the page without a mic.
      const response = await withRetry(async () => {
        const reply = await fetch(`${API_PREFIX}/assistant/voice`, {
          headers: { Accept: "application/json" },
          credentials: "include",
        });
        if (reply.status >= 500) throw new ApiError("Voice check failed", reply.status, "voice_check");
        return reply;
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { enabled?: unknown; provider?: unknown };
      if (body.enabled !== true) return null;
      return body.provider === "whisper" ? "whisper" : "gemini";
    } catch {
      return null;
    }
  }

  async transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
    if (!csrfToken()) await bootstrapCsrf();
    const send = () => {
      const form = new FormData();
      form.append("audio", audio, "speech.webm");
      const token = csrfToken();
      return fetch(`${API_PREFIX}/assistant/transcribe`, {
        method: "POST",
        headers: token ? { [CSRF_HEADER]: token } : {},
        credentials: "include",
        body: form,
        signal,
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

/** Mock mode has no server, so there is no voice. */
export class MockTranscriber implements Transcriber {
  async available(): Promise<VoiceProvider | null> {
    return null;
  }

  async transcribe(): Promise<string> {
    throw new Error("Server transcription is not available in mock mode.");
  }
}

export const transcriber: Transcriber =
  apiMode === "http" ? new HttpTranscriber() : new MockTranscriber();

let availability: Promise<VoiceProvider | null> | null = null;

/** One availability request per page load, shared by every mounted control. */
export function serverVoiceProvider(): Promise<VoiceProvider | null> {
  availability ??= transcriber.available().catch(() => null);
  return availability;
}

/** Test seam. */
export function resetTranscriberAvailability(): void {
  availability = null;
}
