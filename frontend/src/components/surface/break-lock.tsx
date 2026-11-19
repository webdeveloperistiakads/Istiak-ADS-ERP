"use client";

import { Coffee, LogOut } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import type { BreakEntry } from "@/lib/api/phase8-types";
import { useLogout } from "@/lib/auth/session";
import { formatDuration, formatTime } from "@/lib/format";
import { useActiveBreak, useLiveNow, useStopBreak } from "@/lib/hooks/use-breaks";
import { t } from "@/lib/i18n";
import { breakSeconds, dhakaTime, formatClock, isOverLimit, toMinutesRounded } from "@/lib/logic/time";

/**
 * Lunch Zone lock. While a break runs, a centred timer covers the employee
 * app: the page behind is inert, Escape and outside clicks do nothing, and
 * only "Stop break" or "Log out" work. The running break lives in session state
 * store, so a refresh brings the lock straight back.
 */
export function BreakLock() {
  const active = useActiveBreak();
  const stop = useStopBreak();
  const logout = useLogout();
  const toast = useToast();
  const entry = active.data ?? null;
  const now = useLiveNow(Boolean(entry));
  const [ended, setEnded] = useState<BreakEntry | null>(null);
  const lastId = useRef<string | null>(null);
  const stoppedHere = useRef<string | null>(null);

  // A break that disappears without "Stop break" here was ended by the admin.
  useEffect(() => {
    if (entry) {
      lastId.current = entry.id;
      return;
    }
    if (lastId.current && lastId.current !== stoppedHere.current) {
      toast({ title: t("phase8.lunch.adminEndedToast"), tone: "info" });
    }
    lastId.current = null;
  }, [entry, toast]);

  function stopBreak() {
    if (!entry) return;
    // The stop is saved first; the confirmation only opens once it succeeded.
    stop.mutate(entry.id, {
      onSuccess: (saved) => {
        stoppedHere.current = saved.id;
        setEnded(saved);
      },
    });
  }

  const elapsed = entry ? breakSeconds(entry, now) : 0;
  const keepOpen = (event: Event) => event.preventDefault();

  return (
    <>
      <DialogPrimitive.Root open={Boolean(entry)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="animate-fade fixed inset-0 z-[60] bg-navy/85 backdrop-blur-md" />
          <DialogPrimitive.Content
            aria-describedby="break-lock-note"
            onEscapeKeyDown={keepOpen}
            onPointerDownOutside={keepOpen}
            onInteractOutside={keepOpen}
            className="glass-strong animate-pop fixed left-1/2 top-1/2 z-[60] flex w-[calc(100vw-32px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 flex-col items-center p-8 text-center outline-none"
          >
            <span className="glass-tint mb-4 flex size-14 items-center justify-center text-sky-text">
              <Coffee className="size-6" />
            </span>
            <p className="type-eyebrow">{t("nav.lunchZone")}</p>
            <DialogPrimitive.Title className="type-section">{t("phase8.lunch.onBreak")}</DialogPrimitive.Title>
            <p role="timer" aria-live="off" className="tabular my-5 text-5xl font-bold tracking-tight text-white sm:text-6xl">
              {formatClock(elapsed)}
            </p>
            <p id="break-lock-note" className="type-label">
              {entry && t("phase8.lunch.since", { time: formatTime(dhakaTime(entry.startedAt)) })}
              {" · "}
              {t("phase8.lunch.lockNote")}
            </p>
            {entry && isOverLimit(entry, now) && (
              <p role="alert" className="mt-4 w-full rounded-button border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-text">
                {t("phase8.lunch.overHour")}
              </p>
            )}
            {stop.error && <p role="alert" className="mt-4 text-sm text-danger-text">{stop.error.message}</p>}
            <Button size="lg" className="mt-6 w-full" disabled={stop.isPending} onClick={stopBreak}>
              {t("phase8.lunch.stop")}
            </Button>
            <Button variant="ghost" size="sm" className="mt-3" onClick={() => logout.mutate()}>
              <LogOut />
              {t("nav.logOut")}
            </Button>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <Dialog open={ended !== null} onOpenChange={(open) => !open && setEnded(null)}>
        {ended && (
          <DialogContent
            eyebrow={t("nav.lunchZone")}
            title={t("phase8.lunch.ended")}
            description={t("phase8.lunch.endedRange", {
              from: formatTime(dhakaTime(ended.startedAt)),
              to: formatTime(dhakaTime(ended.endedAt ?? ended.startedAt)),
            })}
          >
            <p className="type-label">{t("phase8.lunch.taken")}</p>
            <p className="tabular text-4xl font-bold tracking-tight text-white">
              {formatClock(breakSeconds(ended, ended.endedAt ?? ended.startedAt))}
            </p>
            <p className="type-body mt-2">
              {t("phase8.lunch.takenNote", {
                time: formatDuration(toMinutesRounded(breakSeconds(ended, ended.endedAt ?? ended.startedAt))),
              })}
            </p>
            <DialogFooter>
              <Button onClick={() => setEnded(null)}>{t("phase8.lunch.continue")}</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
