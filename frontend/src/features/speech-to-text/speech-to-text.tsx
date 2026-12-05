"use client";

import { Loader2, Mic, Square, X } from "lucide-react";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useSpeechToText } from "./use-speech-to-text";

export interface SpeechToTextProps {
  /** Host switch. The control also hides itself when neither engine is available. */
  enabled?: boolean;
  disabled?: boolean;
  /** Final text, delivered once per recording. Never auto-sends. */
  onTranscript: (text: string) => void;
  /** Live text while speaking ("" when cleared). Without it the preview shows in the bubble. */
  onPreview?: (text: string) => void;
  /** True while recording or transcribing, so the host can block sending. */
  onActiveChange?: (active: boolean) => void;
  className?: string;
}

const bubble =
  "absolute bottom-full right-0 mb-2 flex max-w-[min(20rem,80vw)] items-center gap-2 rounded-lg border bg-navy px-2.5 py-1.5 text-xs shadow-lg";

/** "45s", "2m 15s" */
function elapsedTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

/** Reusable mic control: live preview, local Whisper final text in the spoken language. */
export function SpeechToText({
  enabled = true,
  disabled = false,
  onTranscript,
  onPreview,
  onActiveChange,
  className,
}: SpeechToTextProps) {
  const speech = useSpeechToText({ onTranscript, onPreview });
  const { listening, transcribing, cancel } = speech;
  const active = listening || transcribing;
  const notify = React.useRef(onActiveChange);

  React.useEffect(() => {
    notify.current = onActiveChange;
  }, [onActiveChange]);

  React.useEffect(() => {
    notify.current?.(active);
  }, [active]);

  React.useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listening, cancel]);

  if (!enabled || !speech.available) return null;

  return (
    <div className={cn("relative flex items-center gap-1", className)}>
      {listening && (
        <div role="status" className={cn(bubble, "border-danger/40 text-danger-text")}>
          <span className="size-2 shrink-0 animate-pulse rounded-full bg-red-500" />
          <span className="min-w-0">
            <span className="whitespace-nowrap">
              {t("speechToText.listening", { elapsed: elapsedTime(speech.seconds) })}
            </span>
            {!onPreview && speech.preview && (
              <span className="mt-0.5 block truncate italic text-body">{speech.preview}</span>
            )}
          </span>
          <button
            type="button"
            onClick={cancel}
            className="ml-1 shrink-0 rounded px-1.5 py-0.5 text-muted hover:text-white"
          >
            {t("speechToText.cancel")}
          </button>
        </div>
      )}
      {transcribing && (
        <div role="status" className={cn(bubble, "border-white/15 text-body")}>
          <Loader2 className="size-3 shrink-0 animate-spin" />
          <span className="whitespace-nowrap">{t("speechToText.transcribing")}</span>
        </div>
      )}
      {speech.error && !active && (
        <div role="alert" className={cn(bubble, "border-danger/40 text-danger-text")}>
          <span>{t(speech.error)}</span>
          <button
            type="button"
            aria-label={t("speechToText.dismissError")}
            onClick={speech.dismissError}
            className="shrink-0 rounded p-0.5 hover:text-white"
          >
            <X className="size-3" />
          </button>
        </div>
      )}
      <button
        type="button"
        disabled={disabled || transcribing}
        onClick={() => (listening ? speech.stop() : void speech.start())}
        aria-label={t(listening ? "speechToText.finishRecording" : "speechToText.recordVoice")}
        aria-pressed={listening}
        aria-busy={transcribing}
        title={speech.liveAvailable ? t("speechToText.liveHint") : undefined}
        className={cn(
          "rounded-xl border p-2",
          listening
            ? "border-danger/40 bg-danger/20 text-danger-text"
            : "border-white/10 text-muted hover:text-white",
          "disabled:opacity-40",
        )}
      >
        {transcribing ? (
          <Loader2 className="size-4 animate-spin" />
        ) : listening ? (
          <Square className="size-4" />
        ) : (
          <Mic className="size-4" />
        )}
      </button>
    </div>
  );
}
