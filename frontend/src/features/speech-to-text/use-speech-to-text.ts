"use client";

import * as React from "react";
import type { MessageKey } from "@/lib/i18n";
import { liveRecognitionSupported, startLiveRecognition, type LiveSession } from "./live-recognition";
import { serverTranscriptionAvailable, transcriber, } from "./transcriber";
import { useSpeechRecorder } from "./use-speech-recorder";

/** Give up on the server after this long, plus the recording's length, and use the live text. */
export const SERVER_TIMEOUT_MS = 25_000;

interface Options {
  onTranscript: (text: string) => void;
  onPreview?: (text: string) => void;
}

/**
 * Hybrid speech-to-text:
 * 1. While the mic is on, the browser's live recognition streams a preview (when supported).
 * 2. When the mic stops, the recording goes to the local Whisper server for the final text.
 * 3. If the server is off or fails, the live preview becomes the final text.
 */
export function useSpeechToText({ onTranscript, onPreview }: Options) {
  const recorder = useSpeechRecorder();
  const [transcribing, setTranscribing] = React.useState(false);
  const [error, setError] = React.useState<MessageKey | null>(null);
  const [preview, setPreviewState] = React.useState("");
  const [server, setServer] = React.useState(false);
  const [live, setLive] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const liveRef = React.useRef<LiveSession | null>(null);
  const previewRef = React.useRef("");
  const handlers = React.useRef({ onTranscript, onPreview });

  React.useEffect(() => {
    handlers.current = { onTranscript, onPreview };
  }, [onTranscript, onPreview]);

  React.useEffect(() => {
    let mounted = true;
    void serverTranscriptionAvailable().then((available) => {
      if (!mounted) return;
      setLive(liveRecognitionSupported());
      setServer(available);
      setReady(true);
    });
    return () => {
      mounted = false;
      liveRef.current?.abort();
      liveRef.current = null;
    };
  }, []);

  const setPreview = React.useCallback((text: string) => {
    previewRef.current = text;
    setPreviewState(text);
    handlers.current.onPreview?.(text);
  }, []);

  const start = React.useCallback(async () => {
    setError(null);
    setPreview("");
    let result;
    let startedAt = 0;
    try {
      result = await recorder.start(() => {
        startedAt = Date.now();
        liveRef.current = startLiveRecognition(setPreview);
      });
    } catch {
      liveRef.current?.abort();
      liveRef.current = null;
      setError("speechToText.micPermissionError");
      return;
    }
    const session = liveRef.current;
    liveRef.current = null;
    if (result.cancelled || !result.audio) {
      session?.abort();
      setPreview("");
      return;
    }

    setTranscribing(true);
    const audio = result.audio;
    const recordedMs = Math.floor((Date.now() - startedAt) / 1000) * 1000;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SERVER_TIMEOUT_MS + recordedMs);
    try {
      const [liveText, serverText] = await Promise.all([
        session ? session.finish() : Promise.resolve(previewRef.current),
        server
          ? transcriber.transcribe(audio, controller.signal).catch(() => null)
          : Promise.resolve(""),
      ]);
      const finalText = (serverText || liveText).trim();
      if (finalText) handlers.current.onTranscript(finalText);
      else if (timedOut) setError("speechToText.timeout");
      else setError(serverText === null ? "speechToText.transcribeError" : "speechToText.noSpeech");
    } finally {
      clearTimeout(timer);
      setTranscribing(false);
      setPreview("");
    }
  }, [recorder, server, setPreview]);

  return {
    /** The control is shown only when at least one engine can produce text. */
    available: ready && (server || live),
    serverAvailable: server,
    liveAvailable: live,
    listening: recorder.listening,
    seconds: recorder.seconds,
    transcribing,
    preview,
    error,
    dismissError: () => setError(null),
    start,
    stop: recorder.stop,
    cancel: recorder.cancel,
  };
}
