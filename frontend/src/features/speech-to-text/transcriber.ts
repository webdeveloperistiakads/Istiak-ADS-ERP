import { apiMode } from "@/lib/api/mode";
import { API_PREFIX, bootstrapCsrf, toApiError } from "@/lib/api/http/fetcher";

/** Languages offered by the speech-to-text control. */
export type SpeechLanguage = "en" | "bn";

/**
 * Final transcription on this company's own server (local faster-whisper, audio in memory only).
 * Separate from the Iris chat client so any text field can reuse speech-to-text.
 */
export interface Transcriber {
  /** True when the server has WHISPER_ENABLED. Never throws. */
  available(): Promise<boolean>;
  transcribe(audio: Blob, language: SpeechLanguage, signal?: AbortSignal): Promise<string>;
}

const CSRF_COOKIE = "XSRF-TOKEN";
const CSRF_HEADER = "X-XSRF-TOKEN";

function csrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const prefix = `${CSRF_COOKIE}=`;
  const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : undefined;
}

export class HttpTranscriber implements Transcriber {
  async available(): Promise<boolean> {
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

  async transcribe(audio: Blob, language: SpeechLanguage, signal?: AbortSignal): Promise<string> {
    if (!csrfToken()) await bootstrapCsrf();
    const send = () => {
      const form = new FormData();
      form.append("audio", audio, "speech.webm");
      form.append("language", language);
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

/** Mock mode has no server: only the browser's live recognition is used. */
export class MockTranscriber implements Transcriber {
  async available(): Promise<boolean> {
    return false;
  }

  async transcribe(): Promise<string> {
    throw new Error("Server transcription is not available in mock mode.");
  }
}

export const transcriber: Transcriber =
  apiMode === "http" ? new HttpTranscriber() : new MockTranscriber();

let availability: Promise<boolean> | null = null;

/** One availability request per page load, shared by every mounted control. */
export function serverTranscriptionAvailable(): Promise<boolean> {
  availability ??= transcriber.available().catch(() => false);
  return availability;
}

/** Test seam. */
export function resetTranscriberAvailability(): void {
  availability = null;
}
