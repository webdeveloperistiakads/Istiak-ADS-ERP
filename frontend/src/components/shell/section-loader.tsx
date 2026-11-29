"use client";

import { usePathname } from "next/navigation";
import * as React from "react";
import { t } from "@/lib/i18n";
import type { UserRole } from "@/types";
import { sidebarNav } from "./nav";
import { scenes } from "./section-scenes";
import "./section-loader.css";

/** How long a scene stays up, including its fade (matches section-loader.css). */
export const SCENE_MS = 1300;

const sectionOf = (path: string) => path.split("/")[2] ?? "";

/**
 * A short themed animation over the content area each time another sidebar section opens.
 * The first page load keeps the Edge Sweep loader, and moving within a section shows nothing.
 * It never blocks clicks; the page loads underneath.
 */
export function SectionLoader({ panel }: { panel: UserRole }) {
  const section = sectionOf(usePathname());
  const [previous, setPrevious] = React.useState(section);
  const [active, setActive] = React.useState<string | null>(null);

  // Set during render so the new page never flashes before its scene.
  if (section !== previous) {
    setPrevious(section);
    setActive(section);
  }

  React.useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setActive(null), SCENE_MS);
    return () => window.clearTimeout(timer);
  }, [active]);

  const item = sidebarNav[panel]
    .flatMap((group) => group.items)
    .find((entry) => sectionOf(entry.href) === active);
  if (!active || !item || !scenes[active]) return null;
  const page = t(item.label);

  return (
    <div
      // Restarts the animation when another section is opened mid-scene.
      key={active}
      role="status"
      data-section={active}
      className="section-loader pointer-events-none fixed inset-x-0 bottom-[72px] top-16 z-10 flex flex-col items-center justify-center gap-6 lg:bottom-0 lg:left-64 lg:top-20"
    >
      <svg viewBox="0 0 120 120" aria-hidden className="section-scene">
        {scenes[active]}
      </svg>
      <div className="sl-caption flex flex-col items-center gap-3">
        <p className="type-section">{page}</p>
        <span aria-hidden className="h-1 w-40 overflow-hidden rounded-full bg-white/10">
          <span className="sl-bar block h-full rounded-full bg-sky" />
        </span>
        <span className="sr-only">{t("shell.loadingPage", { page })}</span>
      </div>
    </div>
  );
}
