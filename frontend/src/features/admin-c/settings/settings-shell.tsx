"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { PageHeader } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useTwoFactorEnabled } from "@/lib/auth/session";
import { useReducedMotion } from "@/lib/hooks/use-reduced-motion";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  BackGuard,
  guardedHref,
  SettingsGuardContext,
  type DirtyPage,
  type PendingLeave,
  type SettingsGuard,
} from "./leave-guard";
import {
  DEFAULT_SETTINGS_PAGE,
  SETTINGS_PAGES,
  settingsHref,
  settingsPageFromPath,
  settingsPageLabel,
  settingsPathForHash,
  type SettingsPageId,
} from "./pages";
import { SettingsSkeleton } from "./skeleton";

/** How long a page may take to arrive before its skeleton replaces the old page. */
const SKELETON_DELAY = 120;

const subscribeHash = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/** On /admin/settings/ itself: the page an old `#section` link points at (Company info by default). */
export function useHashSettingsPage(): SettingsPageId {
  const path = useSyncExternalStore(
    subscribeHash,
    () => settingsPathForHash(window.location.hash),
    () => settingsHref(DEFAULT_SETTINGS_PAGE),
  );
  return settingsPageFromPath(path) ?? DEFAULT_SETTINGS_PAGE;
}

/** Shared frame for every settings page: header, the settings menu and the unsaved-changes guard. */
export function SettingsShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const hashPage = useHashSettingsPage();
  const current = settingsPageFromPath(pathname) ?? hashPage;
  const reduced = useReducedMotion();

  const [dirty, setDirty] = useState<DirtyPage | null>(null);
  const [pending, setPending] = useState<PendingLeave | null>(null);
  const [saving, setSaving] = useState(false);
  // The menu item just clicked: highlighted at once; its skeleton shows if the page is slow to arrive.
  const [target, setTarget] = useState<{ id: SettingsPageId; slow: boolean } | null>(null);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setTarget(null);
  }

  const dirtyRef = useRef(dirty);
  const leaving = useRef(false);
  const backGuard = useRef<BackGuard | null>(null);
  useLayoutEffect(() => {
    dirtyRef.current = dirty;
  });

  const guard = useMemo<SettingsGuard>(
    () => ({
      report: (page, from) => setDirty((now) => (page ? page : now?.id === from ? null : now)),
    }),
    [],
  );

  useEffect(() => {
    leaving.current = false;
  }, [pathname]);

  // Browser Back: arm while dirty, drop the extra history entry once the edits are saved or undone.
  useEffect(() => {
    backGuard.current ??= new BackGuard(window.history, window.location);
    const back = backGuard.current;
    if (dirty) back.arm();
    else if (!leaving.current) back.disarm();
  }, [dirty]);

  useEffect(() => {
    const onPopState = () => {
      if (backGuard.current?.onPopState(dirtyRef.current !== null) === "ask") setPending({ kind: "back" });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Closing or reloading the tab: only the browser's own prompt is allowed there.
  // In-app links (settings menu, sidebar, top bar) ask with the app's dialog.
  const isDirty = dirty !== null;
  useEffect(() => {
    if (!isDirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = guardedHref(link, event, window.location);
      if (!href) return;
      event.preventDefault();
      event.stopPropagation();
      setPending({ kind: "href", href });
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [isDirty]);

  function showTarget(id: SettingsPageId) {
    if (id === current) return;
    setTarget({ id, slow: false });
    window.setTimeout(
      () => setTarget((now) => (now?.id === id ? { id, slow: true } : now)),
      reduced ? 0 : SKELETON_DELAY,
    );
  }

  function proceed(leave: PendingLeave) {
    setPending(null);
    leaving.current = true;
    if (leave.kind === "back") {
      window.history.back();
      return;
    }
    const page = settingsPageFromPath(new URL(leave.href, window.location.href).pathname);
    if (page) showTarget(page);
    // The extra Back entry is replaced by the next page instead of left behind.
    if (backGuard.current?.release()) router.replace(leave.href);
    else router.push(leave.href);
  }

  function keepEditing() {
    if (pending?.kind === "back") backGuard.current?.arm();
    setPending(null);
  }

  async function saveAndContinue(leave: PendingLeave) {
    if (!dirty?.save) return;
    setSaving(true);
    leaving.current = true;
    const ok = await dirty.save();
    setSaving(false);
    if (ok) proceed(leave);
    else leaving.current = false;
  }

  const active = target?.id ?? current;
  const content =
    target && target.id !== current && target.slow ? <SettingsSkeleton page={target.id} /> : children;

  return (
    <SettingsGuardContext.Provider value={guard}>
      <PageHeader
        breadcrumb={t("adminC.supportBreadcrumb")}
        title={t("nav.settings")}
        subtitle={t("adminC.settingsIntro")}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <SettingsMenu active={active} dirty={dirty?.id ?? null} onPick={showTarget} reduced={reduced} />
        <div className="flex min-w-0 flex-col gap-6">{content}</div>
      </div>

      <Dialog open={pending !== null} onOpenChange={(open) => !open && keepEditing()}>
        {pending && (
          <DialogContent
            title={t("adminC.unsavedTitle")}
            description={
              dirty
                ? t("adminC.unsavedBody", { section: t(settingsPageLabel(dirty.id)) })
                : t("adminC.unsavedPageBody")
            }
          >
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={keepEditing}>
                {t("adminC.unsavedStay")}
              </Button>
              <Button type="button" variant="secondary" disabled={saving} onClick={() => proceed(pending)}>
                {t("adminC.unsavedDiscard")}
              </Button>
              {/* The Stellar credential needs the "Confirm it's you" check, so it is saved from its page. */}
              {dirty?.save && (
                <Button type="button" disabled={saving} onClick={() => void saveAndContinue(pending)}>
                  {saving ? t("adminC.saving") : t("adminC.unsavedSave")}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </SettingsGuardContext.Provider>
  );
}

/**
 * The settings menu: real links, a highlight that slides to the active item, a dot on the page
 * with unsaved edits. A vertical list on desktop, a horizontal scrolling tab bar on phones.
 */
function SettingsMenu({
  active,
  dirty,
  onPick,
  reduced,
}: {
  active: SettingsPageId;
  dirty: SettingsPageId | null;
  onPick: (id: SettingsPageId) => void;
  reduced: boolean;
}) {
  const nav = useRef<HTMLElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const twoFactorOn = useTwoFactorEnabled();
  const pages = SETTINGS_PAGES.filter((page) => twoFactorOn || page.id !== "two-factor");

  useLayoutEffect(() => {
    const menu = nav.current;
    const mark = indicator.current;
    if (!menu || !mark) return;
    const place = () => {
      const item = menu.querySelector<HTMLElement>(`[data-settings-item="${active}"]`);
      if (!item) return;
      mark.style.width = item.offsetWidth + "px";
      mark.style.height = item.offsetHeight + "px";
      mark.style.transform = `translate(${item.offsetLeft}px, ${item.offsetTop}px)`;
      mark.style.opacity = "1";
      // Phone tab bar: keep the active tab in view.
      if (menu.scrollWidth > menu.clientWidth) {
        const left = item.offsetLeft - (menu.clientWidth - item.offsetWidth) / 2;
        menu.scrollTo?.({
          left: Math.max(0, left),
          behavior: reduced || !mark.dataset.ready ? "auto" : "smooth",
        });
      }
    };
    place();
    // First placement jumps; later moves slide.
    const frame = requestAnimationFrame(() => {
      mark.dataset.ready = "true";
    });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(menu);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [active, reduced]);

  return (
    <nav
      ref={nav}
      data-settings-nav
      aria-label={t("nav.settings")}
      className="glass relative flex min-w-0 gap-1 overflow-x-auto p-2 [scrollbar-width:none] lg:sticky lg:top-6 lg:flex-col lg:overflow-visible"
    >
      <span
        ref={indicator}
        aria-hidden
        data-testid="settings-indicator"
        className="pointer-events-none absolute top-0 left-0 rounded-button border border-sky/40 bg-sky-soft opacity-0 data-[ready=true]:transition-[transform,width,height] data-[ready=true]:duration-[240ms] data-[ready=true]:ease-[cubic-bezier(0.2,0.7,0.2,1)]"
      />
      {pages.map(({ id, label }) => (
        <Link
          key={id}
          href={settingsHref(id)}
          data-settings-item={id}
          aria-current={active === id ? "page" : undefined}
          onClick={() => onPick(id)}
          className={cn(
            "relative z-10 flex shrink-0 items-center justify-between gap-2 rounded-button border border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted transition-colors hover:text-white",
            active === id ? "text-white" : "hover:bg-white/5",
          )}
        >
          {t(label)}
          {dirty === id && (
            <span className="size-2 shrink-0 rounded-full bg-warning" aria-label={t("adminC.unsavedBadge")} />
          )}
        </Link>
      ))}
    </nav>
  );
}
