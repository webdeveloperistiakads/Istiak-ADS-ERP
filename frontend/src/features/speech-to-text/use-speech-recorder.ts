"use client";

import * as React from "react";

export const MAX_RECORDING_SECONDS = 60;

interface RecorderResult {
  audio: Blob | null;
  cancelled: boolean;
}

/**
 * Owns the MediaRecorder lifecycle (mic stream, 60 s cap, cancel). `start` resolves when the
 * recording ends; `onStarted` fires once the microphone is actually recording.
 */
export function useSpeechRecorder() {
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const timerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelledRef = React.useRef(false);
  const resolveRef = React.useRef<((result: RecorderResult) => void) | null>(null);
  const [listening, setListening] = React.useState(false);
  const [seconds, setSeconds] = React.useState(0);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const release = React.useCallback(() => {
    clearTimer();
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    chunksRef.current = [];
  }, [clearTimer]);

  const stop = React.useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const cancel = React.useCallback(() => {
    cancelledRef.current = true;
    stop();
  }, [stop]);

  const start = React.useCallback(async (onStarted?: () => void): Promise<RecorderResult> => {
    if (recorderRef.current) return { audio: null, cancelled: true };
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const failSetup = (error: unknown): never => {
      stream.getTracks().forEach((track) => track.stop());
      clearTimer();
      recorderRef.current = null;
      streamRef.current = null;
      chunksRef.current = [];
      resolveRef.current = null;
      setListening(false);
      setSeconds(0);
      throw error;
    };
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch (error) {
      return failSetup(error);
    }
    chunksRef.current = [];
    cancelledRef.current = false;
    streamRef.current = stream;
    recorderRef.current = recorder;

    return new Promise<RecorderResult>((resolve) => {
      resolveRef.current = resolve;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const cancelled = cancelledRef.current;
        const audio = cancelled
          ? null
          : new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        release();
        setListening(false);
        setSeconds(0);
        resolveRef.current = null;
        resolve({ audio, cancelled });
      };
      try {
        recorder.start();
      } catch (error) {
        failSetup(error);
      }
      onStarted?.();
      setListening(true);
      setSeconds(0);
      const started = Date.now();
      timerRef.current = setInterval(() => {
        const elapsed = Math.min(MAX_RECORDING_SECONDS, Math.floor((Date.now() - started) / 1000));
        setSeconds(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS && recorder.state !== "inactive") recorder.stop();
      }, 250);
    });
  }, [clearTimer, release]);

  React.useEffect(
    () => () => {
      cancelledRef.current = true;
      if (recorderRef.current?.state !== "inactive") recorderRef.current?.stop();
      resolveRef.current?.({ audio: null, cancelled: true });
      resolveRef.current = null;
      release();
    },
    [release],
  );

  return { listening, seconds, start, stop, cancel };
}
