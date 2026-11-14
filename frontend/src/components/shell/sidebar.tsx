"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ShellStatus, UserRole } from "@/types";
import { BrandLogo } from "./brand-logo";
import { isActiveRoute, sidebarNav, type NavItem } from "./nav";
import { LiquidSidebarIndicator } from "./liquid-sidebar-indicator";

interface SidebarProps {
  panel: UserRole;
  status?: ShellStatus;
  onLogout: () => void;
  /** Called after a link is chosen (closes the mobile "More" sheet). */
  onNavigate?: () => void;
  /** Overrides the highlighted link (design-system preview only). */
  activeHref?: string;
  className?: string;
}

/** Brand block at the top of the sidebar and on auth-free dev pages. */
export function SidebarBrand({ panel }: { panel: UserRole }) {
  return (
    <div className="flex items-center gap-3">
      <BrandLogo />
      <div className="min-w-0">
        <p className="text-[15px] font-bold leading-5 text-white">{t("app.name")}</p>
        <p className="truncate text-xs leading-4 text-muted">
          {t(panel === "admin" ? "app.adminPanel" : "app.employeePanel")}
        </p>
      </div>
    </div>
  );
}

function NavLink({
  item,
  active,
  badge,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  badge?: number;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      data-sidebar-link=""
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "relative z-10 flex h-11 items-center gap-3 rounded-button border border-transparent px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky",
        active
          ? "font-semibold text-white before:absolute before:bottom-3 before:left-0 before:top-3 before:w-0.5 before:rounded-full before:bg-sky"
          : "text-body hover:text-white",
      )}
    >
      <Icon className={cn("size-[18px] shrink-0", active ? "text-sky" : "text-muted")} />
      <span className="truncate">{t(item.label)}</span>
      {badge ? (
        <span className="tabular ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-danger/25 px-1.5 text-[11px] font-bold text-danger-text">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

/** Full navigation list. Used by the desktop sidebar and the mobile "More" sheet. */
export function SidebarNav({ panel, status, onLogout, onNavigate, activeHref, className }: SidebarProps) {
  const currentPath = usePathname();
  const pathname = activeHref ?? currentPath;
  const online = status?.scannerOnline ?? true;

  return (
    <div className={cn("flex flex-col", className)}>
      <nav aria-label={t("nav.primary")} className="relative isolate flex flex-col gap-1">
        <LiquidSidebarIndicator pathname={pathname} />
        {sidebarNav[panel].map((group) => (
          <div key={group.label} className="flex flex-col gap-1">
            <p className="type-eyebrow relative z-10 px-3.5 pb-1 pt-4">{t(group.label)}</p>
            {group.items.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                active={isActiveRoute(pathname, item.href)}
                badge={item.badge === "complaints" ? status?.openComplaints : undefined}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
      </nav>

      <div className="mt-4 border-t border-line-soft pt-4">
        <div
          className={cn(
            "flex items-start gap-2.5 rounded-button border px-3.5 py-2.5",
            online ? "border-success/30 bg-success/10" : "border-danger/30 bg-danger/10",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "mt-1.5 size-2 shrink-0 rounded-full",
              online ? "bg-success shadow-[0_0_8px_var(--color-success)]" : "bg-danger",
            )}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold leading-[18px] text-white">
              {panel === "employee"
                ? t("shell.fingerprintSynced")
                : t(online ? "shell.scannerOnline" : "shell.scannerOffline")}
            </p>
            {/* Always rendered so the block keeps its height while the status loads. */}
            <p className="tabular text-xs leading-[18px] text-muted">
              {status ? t("shell.lastSync", { time: formatTime(status.lastSync) }) : " "}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-2 flex h-11 w-full items-center gap-3 rounded-button px-3.5 text-sm font-medium text-body transition-colors hover:bg-white/5 hover:text-white"
        >
          <LogOut className="size-[18px] text-muted" />
          {t("nav.logOut")}
        </button>
      </div>
    </div>
  );
}

/** Desktop sidebar: 256px, fixed, shown from 1024px up. */
function Sidebar(props: SidebarProps) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto border-r border-line-soft bg-navy/55 px-3.5 pb-5 backdrop-blur-xl lg:flex">
      <div className="flex h-20 shrink-0 items-center border-b border-line-soft px-2">
        <SidebarBrand panel={props.panel} />
      </div>
      <SidebarNav {...props} />
    </aside>
  );
}

export function AdminSidebar(props: Omit<SidebarProps, "panel">) {
  return <Sidebar panel="admin" {...props} />;
}

export function EmployeeSidebar(props: Omit<SidebarProps, "panel">) {
  return <Sidebar panel="employee" {...props} />;
}
