"use client";

import { ChevronLeft } from "lucide-react";
import * as React from "react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface AuthScreenProps {
  /** Big mark above the title: the logo (login) or an icon tile. */
  mark?: React.ReactNode;
  /** First-login progress, 1–3. Draws the three step bars. */
  step?: 1 | 2 | 3;
  /** Shows "STEP n OF 3" under the bars. */
  showStepLabel?: boolean;
  title: string;
  description?: React.ReactNode;
  /** Mobile only: back button in the top-left corner, with the small logo beside it. */
  onBack?: () => void;
  /** Under the card on desktop; pinned to the bottom of the screen on mobile. */
  footer?: React.ReactNode;
  /** Extra notes under the card (desktop only). */
  notes?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}

/**
 * Frame for every auth page.
 * Desktop: one centered glass card (440px, padding 36) holding header and form.
 * Mobile (PDF pages 5–6): header sits on the page, the form gets its own card,
 * and the footer drops to the bottom of the screen.
 */
export function AuthScreen({
  mark,
  step,
  showStepLabel,
  title,
  description,
  onBack,
  footer,
  notes,
  wide,
  children,
}: AuthScreenProps) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-5 pb-8 pt-10 sm:justify-center sm:py-10">
      {onBack && (
        <div className="relative mb-6 flex h-11 w-full max-w-[440px] items-center justify-center sm:hidden">
          <Button
            variant="secondary"
            size="icon"
            aria-label={t("auth.back")}
            onClick={onBack}
            className="absolute left-0"
          >
            <ChevronLeft />
          </Button>
          <BrandLogo size={40} />
        </div>
      )}

      <div
        className={cn(
          "flex w-full flex-1 flex-col sm:glass sm:flex-none sm:p-9",
          wide ? "max-w-[480px]" : "max-w-[440px]",
        )}
      >
        <header className="flex flex-col items-center text-center">
          {step && (
            <div
              role="img"
              aria-label={t("auth.stepOf", { step, total: 3 })}
              className="mb-3 flex gap-1.5"
            >
              {[1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={cn("h-1 w-7 rounded-full", index <= step ? "bg-sky" : "bg-white/15")}
                />
              ))}
            </div>
          )}
          {step && showStepLabel && (
            <p aria-hidden className="type-eyebrow mb-2">
              {t("auth.stepOf", { step, total: 3 })}
            </p>
          )}
          {mark && <div className="mb-5">{mark}</div>}
          <h1 className="type-title">{title}</h1>
          {description && <p className="type-body mt-2.5 max-w-[380px] text-[15px]">{description}</p>}
        </header>

        {/* Own card on mobile; dissolves into the outer card from 640px up. */}
        <div className="glass mt-6 flex flex-col p-5 sm:contents">
          <div className="flex flex-col sm:mt-6">{children}</div>
        </div>

        {footer && (
          <div className="type-label mt-auto pt-8 text-center sm:mt-5 sm:pt-0">{footer}</div>
        )}
      </div>

      {notes && (
        <ul className="type-label mt-5 hidden max-w-[440px] flex-col items-center gap-1 text-center text-xs sm:flex">
          {notes}
        </ul>
      )}
    </main>
  );
}

/** 72px icon tile above auth titles (key, shield, mail). */
export function IconTile({ children }: { children: React.ReactNode }) {
  return (
    <span className="glass-tint flex size-[72px] items-center justify-center rounded-[20px] text-sky-text [&_svg]:size-7">
      {children}
    </span>
  );
}

/** Inline form error (wrong password, wrong code, lock message). */
export function FormError({ id, children }: { id?: string; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-[13px] font-medium leading-[18px] text-danger-text">
      {children}
    </p>
  );
}

/** Small text link used inside auth cards. */
export const linkClass =
  "rounded-sm font-medium text-sky-text underline-offset-4 transition-colors hover:text-white hover:underline";
