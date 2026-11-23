import type { SpeechLanguage } from "./transcriber";

/**
 * Live preview through the browser's Web Speech API (Chrome, Edge, Safari).
 * Note: Chrome and Edge send this audio to the browser vendor's speech service. The text it
 * produces is only a preview; the final text comes from the local server when available.
 */

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: RecognitionAlternative;
}
interface RecognitionEvent {
  readonly results: { readonly length: number; [index: number]: RecognitionResult };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

const LOCALES: Record<SpeechLanguage, string> = { en: "en-US", bn: "bn-BD" };

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function liveRecognitionSupported(): boolean {
  return recognitionConstructor() !== null;
}

export interface LiveSession {
  /** Stops listening and resolves with the last text once the browser delivers it (max 1.5 s). */
  finish(): Promise<string>;
  /** Stops immediately and discards the text. */
  abort(): void;
}

/** Joins every result (final and interim) into one running transcript. */
export function joinResults(event: RecognitionEvent): string {
  const parts: string[] = [];
  for (let i = 0; i < event.results.length; i += 1) {
    const text = event.results[i]?.[0]?.transcript?.trim();
    if (text) parts.push(text);
  }
  return parts.join(" ");
}

/** Starts a live session, or returns null when the browser has no speech recognition. */
export function startLiveRecognition(
  language: SpeechLanguage,
  onText: (text: string) => void,
): LiveSession | null {
  const Ctor = recognitionConstructor();
  if (!Ctor) return null;

  let active = true;
  let committed = "";
  let current = "";
  let endResolver: (() => void) | null = null;
  let recognition: Recognition;

  const latest = () => [committed, current].filter(Boolean).join(" ");

  const open = () => {
    recognition = new Ctor();
    recognition.lang = LOCALES[language];
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      current = joinResults(event);
      onText(latest());
    };
    recognition.onerror = (event) => {
      // Permission, network or unsupported-language errors end the preview only;
      // the recording and server transcription carry on.
      if (event.error !== "no-speech" && event.error !== "aborted") active = false;
    };
    recognition.onend = () => {
      // Browsers end a session after a pause; keep listening until the user stops.
      if (active) {
        committed = latest();
        current = "";
        try {
          open();
          return;
        } catch {
          active = false;
        }
      }
      endResolver?.();
      endResolver = null;
    };
    recognition.start();
  };

  try {
    open();
  } catch {
    return null;
  }

  return {
    finish() {
      if (!active) return Promise.resolve(latest());
      active = false;
      return new Promise<string>((resolve) => {
        const done = () => resolve(latest());
        const timer = setTimeout(done, 1500);
        endResolver = () => {
          clearTimeout(timer);
          done();
        };
        try {
          recognition.stop();
        } catch {
          endResolver();
        }
      });
    },
    abort() {
      active = false;
      endResolver = null;
      try {
        recognition.abort();
      } catch {
        // already stopped
      }
    },
  };
}
