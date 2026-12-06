"use client";

import { withBrand } from "@/components/iris/brand-name";
import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ShellStatus, UserRole } from "@/types";
import { BrandLogo } from "./brand-logo";
import { isActiveRoute, sidebarNav, type NavItem } from "./nav";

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
  const isIris = item.label === "nav.iris";
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "flex h-11 items-center gap-3 rounded-button border px-3.5 text-sm transition-colors",
        isIris
          ? cn("iris-nav-pill font-semibold text-white", active && "iris-nav-pill-active")
          : cn(
              "font-medium",
              active
                ? "border-sky/40 bg-sky-soft text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_6px_20px_-8px_rgba(71,172,228,0.6)]"
                : "border-transparent text-body hover:bg-white/5 hover:text-white",
            ),
      )}
    >
      <Icon
        className={cn(
          "relative z-10 shrink-0",
          isIris
            ? "iris-nav-sparkle size-5 text-sky-text"
            : cn("size-[18px]", active ? "text-sky" : "text-muted"),
        )}
      />
      <span className="relative z-10 truncate">{isIris ? withBrand(t(item.label)) : t(item.label)}</span>
      {badge ? (
        <span className="tabular relative z-10 ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-danger/25 px-1.5 text-[11px] font-bold text-danger-text">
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
      <nav aria-label={t("nav.primary")} className="flex flex-col gap-1">
        {sidebarNav[panel].map((group) => (
          <div key={group.label} className="flex flex-col gap-1">
            <p className="type-eyebrow px-3.5 pb-1 pt-4">{t(group.label)}</p>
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
        {(() => {
          let dotColor = "bg-success";
          let borderColor = "border-success/30 bg-success/10";
          let label = t("shell.fingerprintSynced");

          if (panel === "employee") {
            if (status?.linked === false) {
              dotColor = "bg-warning";
              borderColor = "border-warning/30 bg-warning/10";
              label = "Not linked";
            } else if (!online || status?.syncError) {
              dotColor = "bg-danger";
              borderColor = "border-danger/30 bg-danger/10";
              label = "Sync error";
            } else {
              dotColor = "bg-success shadow-[0_0_8px_var(--color-success)]";
              borderColor = "border-success/30 bg-success/10";
              label = t("shell.fingerprintSynced");
            }
          } else {
            dotColor = online ? "bg-success shadow-[0_0_8px_var(--color-success)]" : "bg-danger";
            borderColor = online ? "border-success/30 bg-success/10" : "border-danger/30 bg-danger/10";
            label = t(online ? "shell.scannerOnline" : "shell.scannerOffline");
          }

          return (
            <div className={cn("flex items-start gap-2.5 rounded-button border px-3.5 py-2.5", borderColor)}>
              <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", dotColor)} />
              <div className="min-w-0">
                <p className="text-xs font-semibold leading-[18px] text-white">{label}</p>
                <p className="tabular text-xs leading-[18px] text-muted">
                  {status ? t("shell.lastSync", { time: formatTime(status.lastSync) }) : " "}
                </p>
              </div>
            </div>
          );
        })()}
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
