"use client";

import * as React from "react";
import type { SpeechLanguage } from "./transcriber";

const STORAGE_KEY = "istiak.speechLanguage";
const listeners = new Set<() => void>();
let fallback: SpeechLanguage = "en";

function read(): SpeechLanguage {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "bn" || stored === "en" ? stored : fallback;
  } catch {
    return fallback;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Remembers the viewer's speech language (English or Bangla) in this browser. */
export function useSpeechLanguage() {
  const language = React.useSyncExternalStore(subscribe, read, () => "en" as const);

  const toggle = React.useCallback(() => {
    const next: SpeechLanguage = read() === "en" ? "bn" : "en";
    fallback = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // private window or blocked storage: keep the choice for this page only
    }
    listeners.forEach((listener) => listener());
  }, []);

  return { language, toggle };
}
