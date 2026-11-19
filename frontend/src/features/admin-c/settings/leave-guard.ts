"use client";
import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";
import type { SettingsPageId } from "./pages";

/** The page with unsaved edits; `save` is missing when the page cannot save from the dialog (Stellar). */
export interface DirtyPage {
  id: SettingsPageId;
  save?: () => Promise<boolean>;
}

/** Where the admin wanted to go when unsaved edits stopped them. */
export type PendingLeave = { kind: "href"; href: string } | { kind: "back" };

export interface SettingsGuard {
  report: (page: DirtyPage | null, from: SettingsPageId) => void;
}

export const SettingsGuardContext = createContext<SettingsGuard | null>(null);

/**
 * A settings page tells the shell whether it has unsaved edits, so the menu shows the dot and
 * leaving asks first. `save` resolves true when the server accepted the edits.
 */
export function useSettingsDirty(id: SettingsPageId, dirty: boolean, save?: () => Promise<boolean>) {
  const guard = useContext(SettingsGuardContext);
  const latest = useRef(save);
  useLayoutEffect(() => {
    latest.current = save;
  });
  const canSave = Boolean(save);
  useEffect(() => {
    guard?.report(dirty ? { id, save: canSave ? () => latest.current!() : undefined } : null, id);
  }, [guard, id, dirty, canSave]);
  useEffect(() => () => guard?.report(null, id), [guard, id]);
}

/**
 * Which in-app link click must ask first: same origin, a different page, opened in this tab.
 * Returns the in-app href to continue to, or null to let the click through.
 */
export function guardedHref(link: HTMLAnchorElement, event: MouseEvent, here: Location): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
  const raw = link.getAttribute("href") ?? "";
  if (raw.startsWith("#")) return null;
  const url = new URL(raw, here.href);
  if (url.origin !== here.origin || url.pathname === here.pathname) return null;
  return url.pathname + url.search + url.hash;
}

/**
 * Browser Back with unsaved edits. The app router owns `popstate` and cannot be stopped, so while a
 * page is dirty an extra copy of the current history entry is pushed. Back then lands on the same
 * URL (nothing visible changes) and the shell asks; continuing steps back once more.
 */
export class BackGuard {
  private armedHref: string | null = null;
  private ignoreNext = false;

  constructor(
    private readonly history: History,
    private readonly location: Location,
  ) {}

  get armed() {
    return this.armedHref !== null;
  }

  arm() {
    if (this.armedHref !== null) return;
    this.armedHref = this.location.href;
    this.history.pushState(this.history.state, "", this.location.href);
  }

  /** Drop the extra entry again (edits saved or undone while staying on the page). */
  disarm() {
    if (this.armedHref === null) return;
    this.armedHref = null;
    this.ignoreNext = true;
    this.history.back();
  }

  /** Leaving through a link: the extra entry is replaced by the next page instead of popped. */
  release() {
    const wasArmed = this.armedHref !== null;
    this.armedHref = null;
    return wasArmed;
  }

  /** On popstate: "ask" when Back hit the extra entry with edits still unsaved. */
  onPopState(dirty: boolean): "ask" | "ignore" {
    if (this.ignoreNext) {
      this.ignoreNext = false;
      return "ignore";
    }
    if (this.armedHref === null || this.location.href !== this.armedHref) return "ignore";
    this.armedHref = null;
    if (dirty) return "ask";
    this.history.back();
    return "ignore";
  }
}
