"use client";

import * as React from "react";
import type { MessageKey } from "@/lib/i18n";
import { serverVoiceProvider, transcriber, type VoiceProvider } from "./transcriber";
import { useSpeechRecorder } from "./use-speech-recorder";

/** Whisper only: give up after this long, plus the recording's length. */
export const SERVER_TIMEOUT_MS = 25_000;

interface Options {
  /** Gemini: the finished recording, to be sent to Istiak AI as audio. */
  onAudio: (audio: Blob) => void;
  /** Whisper: the finished text. */
  onTranscript: (text: string) => void;
}

/**
 * Records a voice note. The server says what happens next: hand the audio to the host (Gemini
 * hears it directly), or turn it into text on the company server (Whisper). The browser's own
 * speech recognition is never used.
 */
export function useSpeechToText({ onAudio, onTranscript }: Options) {
  const recorder = useSpeechRecorder();
  const [transcribing, setTranscribing] = React.useState(false);
  const [error, setError] = React.useState<MessageKey | null>(null);
  const [provider, setProvider] = React.useState<VoiceProvider | null>(null);
  const handlers = React.useRef({ onAudio, onTranscript });

  React.useEffect(() => {
    handlers.current = { onAudio, onTranscript };
  }, [onAudio, onTranscript]);

  React.useEffect(() => {
    let mounted = true;
    void serverVoiceProvider().then((value) => {
      if (mounted) setProvider(value);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const start = React.useCallback(async () => {
    setError(null);
    let startedAt = 0;
    let result;
    try {
      result = await recorder.start(() => {
        startedAt = Date.now();
      });
    } catch {
      setError("speechToText.micPermissionError");
      return;
    }
    if (result.cancelled || !result.audio) return;
    const audio = result.audio;
    if (!audio.size) {
      setError("speechToText.noSpeech");
      return;
    }
    if (provider !== "whisper") {
      handlers.current.onAudio(audio);
      return;
    }

    setTranscribing(true);
    const recordedMs = Math.floor((Date.now() - startedAt) / 1000) * 1000;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SERVER_TIMEOUT_MS + recordedMs);
    try {
      const text = (await transcriber.transcribe(audio, controller.signal)).trim();
      if (text) handlers.current.onTranscript(text);
      else setError("speechToText.noSpeech");
    } catch {
      setError(timedOut ? "speechToText.timeout" : "speechToText.transcribeError");
    } finally {
      clearTimeout(timer);
      setTranscribing(false);
    }
  }, [provider, recorder]);

  return {
    available: provider !== null,
    listening: recorder.listening,
    seconds: recorder.seconds,
    transcribing,
    error,
    dismissError: () => setError(null),
    start,
    stop: recorder.stop,
    cancel: recorder.cancel,
  };
}
