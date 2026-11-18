"use client";

import { Sparkles, X } from "lucide-react";
import { useState } from "react";
import { t } from "@/lib/i18n";
import type { UserRole } from "@/types";
import { IrisChat } from "./iris-chat";

/** Floating launcher on every signed-in page; opens the compact Iris panel. */
export function AskIris({ role }: { role: UserRole }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="pointer-events-none fixed bottom-24 right-4 z-40 flex flex-col items-end gap-3 lg:bottom-7 lg:right-7">
      {open ? (
        <div className="pointer-events-auto">
          <IrisChat role={role} compact onClose={() => setOpen(false)} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? t("iris.close") : t("iris.ask")}
        aria-expanded={open}
        title={t("iris.ask")}
        className={cnLauncher}
      >
        {open ? <X className="size-5" /> : <Sparkles className="size-5" />}
        {!open ? <span className="hidden text-sm font-bold sm:inline">{t("iris.ask")}</span> : null}
      </button>
    </div>
  );
}

const cnLauncher =
  "gloss pointer-events-auto inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/30 px-4 text-navy shadow-[0_12px_32px_-10px_rgba(71,172,228,0.95)] transition-transform hover:brightness-110 active:translate-y-px";
