"use client";

import { Loader2 } from "lucide-react";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/iris/ic-icons";
import { useSpeechToText } from "./use-speech-to-text";

export interface SpeechToTextProps {
  /** Host switch. The control also hides itself when the server has no voice. */
  enabled?: boolean;
  disabled?: boolean;
  /** Gemini: the finished recording, once. */
  onAudio: (audio: Blob) => void;
  /** Whisper: final text, delivered once per recording. Never auto-sends. */
  onTranscript: (text: string) => void;
  /** True while recording or transcribing, so the host can block sending. */
  onActiveChange?: (active: boolean) => void;
  className?: string;
}

const bubble =
  "ic-glass absolute bottom-full left-0 mb-2 flex max-w-[min(20rem,80vw)] items-center gap-2 rounded-xl px-3 py-2 text-xs";
/** Recording and processing sit in the composer's button row, so they never cover the text. */
const pill = "flex h-10 min-w-0 items-center gap-2.5 rounded-full border py-1 pl-3.5 pr-1.5 text-xs";
/** Start offsets (ms) of the decorative sound-wave bars. */
const WAVE = [0, 240, 480, 120, 360, 600, 200, 440, 80, 320];
/** Resting height (px) of each bar, so the wave looks like a voice and not a fence. */
const WAVE_HEIGHT = [10, 18, 26, 14, 30, 20, 12, 24, 16, 22];

/** "45s", "2m 15s" */
function elapsedTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

/** Reusable mic control: record a voice note of any length; no language to choose. */
export function SpeechToText({
  enabled = true,
  disabled = false,
  onAudio,
  onTranscript,
  onActiveChange,
  className,
}: SpeechToTextProps) {
  const speech = useSpeechToText({ onAudio, onTranscript });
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
        <div role="status" className={cn(pill, "border-[#f87171]/30 bg-[#f87171]/10")}>
          <span aria-hidden className="ic-rec-dot" />
          <span aria-hidden className="ic-wave hidden sm:flex">
            {WAVE.map((delay, index) => (
              <i key={index} style={{ animationDelay: `${delay}ms`, height: WAVE_HEIGHT[index] }} />
            ))}
          </span>
          <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-[#eaf1fb]">
            {t("speechToText.listening", { elapsed: elapsedTime(speech.seconds) })}
          </span>
          <button
            type="button"
            onClick={cancel}
            className="ic-btn ic-btn-ghost ml-1 h-8 shrink-0 gap-1 rounded-full px-3 text-xs hover:!bg-[#7fc0ee]/10"
          >
            <Icon name="close" size={12} stroke={2} />
            {t("speechToText.cancel")}
          </button>
        </div>
      )}
      {transcribing && (
        <div role="status" className={cn(pill, "border-[#b9ddf7]/15 bg-[#15305a]/50 text-[#a9bbd6]")}>
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
          <span className="whitespace-nowrap font-medium">{t("speechToText.transcribing")}</span>
        </div>
      )}
      {speech.error && !active && (
        <div role="alert" className={cn(bubble, "border-danger/40 text-danger-text")}>
          <span>{t(speech.error)}</span>
          <button
            type="button"
            aria-label={t("speechToText.dismissError")}
            onClick={speech.dismissError}
            className="ic-ibtn ic-ibtn-sm"
          >
            <Icon name="close" size={12} stroke={2} />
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
        className={cn(
          listening ? "ic-btn ic-btn-primary size-10 !rounded-full !p-0" : "ic-ibtn",
          "disabled:opacity-40",
        )}
      >
        {transcribing ? (
          <Loader2 className="size-4 animate-spin" />
        ) : listening ? (
          <Icon name="send" size={18} stroke={2} />
        ) : (
          <Icon name="mic" size={20} />
        )}
      </button>
    </div>
  );
}
