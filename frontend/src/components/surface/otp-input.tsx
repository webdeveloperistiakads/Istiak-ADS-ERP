"use client";

import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface OtpInputProps {
  /** Digits typed so far (0–`length` characters). */
  value: string;
  onChange: (value: string) => void;
  /** Called once all boxes are filled. */
  onComplete?: (value: string) => void;
  length?: number;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

/** Six single-digit boxes in two groups of three; supports paste and backspace. */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  invalid,
  disabled,
  autoFocus,
  className,
}: OtpInputProps) {
  const inputs = React.useRef<(HTMLInputElement | null)[]>([]);

  function commit(next: string, focusIndex: number) {
    const digits = next.replace(/\D/g, "").slice(0, length);
    onChange(digits);
    inputs.current[Math.min(focusIndex, length - 1)]?.focus();
    if (digits.length === length) onComplete?.(digits);
  }

  return (
    <div role="group" aria-label={t("otp.label")} className={cn("flex gap-2", className)}>
      {Array.from({ length }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            inputs.current[index] = element;
          }}
          value={value[index] ?? ""}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={1}
          disabled={disabled}
          autoFocus={autoFocus && index === 0}
          aria-label={t("otp.digit", { index: index + 1, total: length })}
          aria-invalid={invalid || undefined}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            const digit = event.target.value.replace(/\D/g, "").slice(-1);
            if (digit) commit(value.slice(0, index) + digit + value.slice(index + 1), index + 1);
          }}
          onKeyDown={(event) => {
            if (event.key === "Backspace") {
              event.preventDefault();
              const target = value[index] ? index : index - 1;
              if (target >= 0) commit(value.slice(0, target), target);
            } else if (event.key === "ArrowLeft") inputs.current[index - 1]?.focus();
            else if (event.key === "ArrowRight") inputs.current[index + 1]?.focus();
          }}
          onPaste={(event) => {
            event.preventDefault();
            const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
            commit(value.slice(0, index) + pasted, index + pasted.length);
          }}
          className={cn(
            "well tabular h-12 w-full min-w-0 max-w-11 text-center text-lg font-semibold text-white outline-none transition-[border-color,box-shadow] focus:border-sky focus:shadow-ring aria-invalid:border-danger aria-invalid:shadow-ring-danger disabled:opacity-50",
            index === length / 2 && "ml-2",
          )}
        />
      ))}
    </div>
  );
}
