"use client";

import { usePathname } from "next/navigation";
import * as React from "react";
import { useLogout, useSession } from "@/lib/auth/session";
import { useMarkNotificationsRead, useNotifications, useShellStatus } from "@/lib/hooks/use-shell";
import { t } from "@/lib/i18n";
import { AskIris } from "@/components/iris/ask-iris";
import { BreakLock } from "@/components/surface/break-lock";
import type { UserRole } from "@/types";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { AdminSidebar, EmployeeSidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { useBrandingFavicon } from "@/lib/hooks/use-branding";

/**
 * Frame for every signed-in page: sidebar (≥1024px) or bottom nav (<1024px),
 * topbar, then the content area with padding 28/32 and gap 24.
 */
export function AppShell({ panel, children }: { panel: UserRole; children: React.ReactNode }) {
  // The layout's RouteGuard has already checked that this user belongs here.
  const { data } = useSession();
  const user = data ?? undefined;
  useBrandingFavicon();
  const { data: status } = useShellStatus(panel);
  const { data: notifications } = useNotifications(panel, Boolean(user));
  const markRead = useMarkNotificationsRead(panel);
  const logout = useLogout();
  const onLogout = () => logout.mutate();
  const pathname = usePathname();
  const onIrisPage = pathname.startsWith("/admin/iris/") || pathname.startsWith("/me/iris/");
  const Sidebar = panel === "admin" ? AdminSidebar : EmployeeSidebar;

  return (
    <>
      <a
        href="#content"
        className="gloss sr-only z-50 rounded-button px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t("shell.skipToContent")}
      </a>
      <Sidebar status={status} onLogout={onLogout} />
      <div
        className={
          onIrisPage ? "flex h-dvh flex-col overflow-hidden lg:pl-64" : "flex min-h-dvh flex-col lg:pl-64"
        }
      >
        <Topbar
          panel={panel}
          user={user}
          notifications={notifications}
          onMarkAllRead={() => markRead.mutate()}
          onLogout={onLogout}
        />
        <main
          id="content"
          tabIndex={-1}
          className={
            onIrisPage
              ? "flex min-h-0 flex-1 flex-col p-3 pb-[84px] outline-none sm:p-4 sm:pb-[88px] lg:p-5"
              : "flex flex-1 flex-col gap-6 px-4 pb-28 pt-5 outline-none sm:px-6 lg:px-8 lg:pb-10 lg:pt-7"
          }
        >
          {children}
        </main>
      </div>
      <MobileBottomNav panel={panel} status={status} onLogout={onLogout} />
      {!onIrisPage && <AskIris role={panel} />}
      {panel === "employee" && <BreakLock />}
    </>
  );
}

interface PageHeaderProps {
  /** Small line above the title, e.g. "Admin · Dashboard". */
  breadcrumb?: string;
  title: string;
  subtitle?: React.ReactNode;
  /** Buttons on the right. */
  actions?: React.ReactNode;
}

export function PageHeader({ breadcrumb, title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {breadcrumb && <p className="type-label mb-1">{breadcrumb}</p>}
        <h1 className="type-title">{title}</h1>
        {subtitle && <p className="type-body mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}
