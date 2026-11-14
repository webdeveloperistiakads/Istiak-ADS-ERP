"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/**
 * Modal (glass strong, radius 20) over a blurred page.
 *
 *   <Dialog open={open} onOpenChange={setOpen}>
 *     <DialogContent eyebrow="Manual points" title="Give or deduct points">…</DialogContent>
 *   </Dialog>
 */
const DialogOrigin = React.createContext<React.RefObject<HTMLElement | null> | null>(null);

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const origin = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    // React autoFocus can run before Radix's open-autofocus callback. Remember
    // the element leaving focus when it enters a different dialog instead.
    function remember(event: FocusEvent) {
      const next = event.target instanceof HTMLElement ? event.target.closest('[role="dialog"]') : null;
      const previous = event.relatedTarget;
      if (!next && event.target instanceof HTMLElement && event.target !== document.body) {
        origin.current = event.target;
      } else if (next && previous instanceof HTMLElement && previous.closest('[role="dialog"]') !== next) {
        origin.current = previous;
      }
    }
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, []);
  return (
    <DialogOrigin.Provider value={origin}>
      <DialogPrimitive.Root {...props} />
    </DialogOrigin.Provider>
  );
}
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

interface DialogContentProps extends Omit<React.ComponentProps<typeof DialogPrimitive.Content>, "title"> {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  description?: React.ReactNode;
  /** "sheet" docks to the bottom edge (mobile "More" menu). */
  variant?: "modal" | "sheet";
}

function DialogContent({
  title,
  eyebrow,
  description,
  variant = "modal",
  className,
  children,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: DialogContentProps) {
  const returnFocus = React.useRef<HTMLElement | null>(null);
  const origin = React.useContext(DialogOrigin);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="animate-overlay fixed inset-0 z-50 bg-navy/70 backdrop-blur-sm" />
      <DialogPrimitive.Content
        onOpenAutoFocus={(event) => {
          const active = document.activeElement;
          returnFocus.current =
            active instanceof HTMLElement && active !== document.body && !active.closest('[role="dialog"]')
              ? active
              : (origin?.current ?? null);
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          // With an autoFocus child, FocusScope already contains focus when it
          // mounts, so Radix may skip the open-autofocus event altogether.
          const trigger = returnFocus.current ?? origin?.current;
          if (!event.defaultPrevented && trigger?.isConnected) {
            event.preventDefault();
            trigger.focus();
          }
        }}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "glass-strong fixed z-50 flex max-h-[calc(100dvh-32px)] flex-col overflow-y-auto p-6 outline-none",
          variant === "modal"
            ? "animate-dialog left-1/2 top-1/2 w-[calc(100vw-32px)] max-w-[504px] -translate-x-1/2 -translate-y-1/2"
            : "animate-pop inset-x-0 bottom-0 max-h-[85dvh] rounded-b-none border-b-0 pb-[max(24px,env(safe-area-inset-bottom))]",
          className,
        )}
        {...props}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow && <p className="type-eyebrow">{eyebrow}</p>}
            <DialogPrimitive.Title className="type-section">{title}</DialogPrimitive.Title>
            {description && (
              <DialogPrimitive.Description className="type-label mt-1">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close asChild>
            <Button variant="secondary" size="icon-sm" aria-label={t("common.close")}>
              <X />
            </Button>
          </DialogPrimitive.Close>
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mt-6 flex flex-wrap justify-end gap-2.5", className)} {...props} />;
}

export { Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger };
