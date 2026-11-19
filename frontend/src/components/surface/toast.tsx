"use client";

import { Toast as ToastPrimitive } from "radix-ui";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { enqueueToast, TOAST_DURATION, type ToastInput, type ToastItem, type ToastTone } from "./toast-queue";

const ToastContext = React.createContext<(toast: ToastInput) => void>(() => {});

/** `const toast = useToast(); toast({ title: "Saved", tone: "success" })` */
export const useToast = () => React.useContext(ToastContext);

const tones: Record<ToastTone, { icon: React.ElementType; className: string }> = {
  success: { icon: CircleCheck, className: "text-success-text" },
  danger: { icon: CircleAlert, className: "text-danger-text" },
  info: { icon: Info, className: "text-sky-text" },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const nextId = React.useRef(0);

  // Max 3 on screen; a repeated message replaces the old one (see toast-queue.ts).
  const push = React.useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    setItems((current) => enqueueToast(current, toast, id));
  }, []);

  return (
    <ToastContext.Provider value={push}>
      <ToastPrimitive.Provider duration={TOAST_DURATION.info}>
        {children}
        {items.map(({ id, title, description, tone = "info" }) => {
          const Icon = tones[tone].icon;
          return (
            <ToastPrimitive.Root
              key={id}
              duration={TOAST_DURATION[tone]}
              onOpenChange={(open) => {
                if (!open) setItems((current) => current.filter((item) => item.id !== id));
              }}
              className="glass-strong animate-pop flex items-start gap-3 p-4"
            >
              <Icon className={cn("mt-0.5 size-5 shrink-0", tones[tone].className)} />
              <div className="min-w-0 flex-1">
                <ToastPrimitive.Title className="text-sm font-semibold text-white">
                  {title}
                </ToastPrimitive.Title>
                {description && (
                  <ToastPrimitive.Description className="type-label mt-0.5">
                    {description}
                  </ToastPrimitive.Description>
                )}
              </div>
              <ToastPrimitive.Close
                aria-label={t("common.close")}
                className="rounded-md p-1 text-muted hover:bg-white/10 hover:text-white"
              >
                <X className="size-4" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed bottom-24 right-4 z-[60] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2.5 outline-none lg:bottom-6 lg:right-6" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
