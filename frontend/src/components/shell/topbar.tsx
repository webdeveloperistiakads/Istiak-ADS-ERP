"use client";

import { Bell, CalendarDays, ChevronDown, LogOut, Search, Settings, User } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Avatar } from "@/components/surface/avatar";
import { EmptyState } from "@/components/surface/empty-state";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { unreadCount } from "@/lib/logic/shell";
import { today } from "@/lib/clock";
import { formatDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AppNotification, SessionUser, UserRole } from "@/types";
import { BrandLogo } from "./brand-logo";
import { homeRoute } from "./nav";

interface TopbarProps {
  panel: UserRole;
  user?: SessionUser;
  notifications?: AppNotification[];
  /** Omit to hide "Mark all read" (design-system preview). */
  onMarkAllRead?: () => void;
  onLogout: () => void;
}

const chip =
  "flex h-11 items-center rounded-button border border-white/15 bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-colors";

/** Focuses the search field when "/" is pressed outside a text field. */
function useSlashShortcut(ref: React.RefObject<HTMLInputElement | null>) {
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
      if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        ref.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ref]);
}

function NotificationsButton({
  panel,
  notifications = [],
  onMarkAllRead,
}: Pick<TopbarProps, "panel" | "notifications" | "onMarkAllRead">) {
  const unread = unreadCount(notifications);
  const taskHref = panel === "admin" ? "/admin/tasks" : "/me/tasks";
  return (
    <Popover>
      <PopoverTrigger
        aria-label={unread ? t("shell.notificationsUnread", { count: unread }) : t("shell.notifications")}
        className={cn(chip, "relative w-11 justify-center text-white hover:bg-white/15")}
      >
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span className="tabular absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-navy bg-danger px-1 text-[10px] font-bold leading-none text-navy">
            {unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(360px,calc(100vw-24px))] p-0">
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
          <p className="type-card">
            {t("shell.notifications")}
            {unread > 0 && (
              <span className="type-label tabular ml-2 font-medium">
                {t("shell.unreadCount", { count: unread })}
              </span>
            )}
          </p>
          {onMarkAllRead && (
            <Button variant="ghost" size="sm" disabled={unread === 0} onClick={onMarkAllRead}>
              {t("shell.markAllRead")}
            </Button>
          )}
        </div>
        {notifications.length === 0 ? (
          <EmptyState
            icon={<Bell />}
            title={t("shell.noNotifications")}
            description={t("shell.noNotificationsBody")}
            className="py-8"
          />
        ) : (
          <ul className="max-h-[360px] overflow-y-auto p-1.5">
            {notifications.map((item) => {
              const isTask = item.relatedType === "task";
              const content = (
                <div className="flex gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-white/5">
                  <span
                    aria-hidden
                    className={cn(
                      "mt-2 size-2 shrink-0 rounded-full",
                      item.read ? "bg-white/15" : "bg-sky shadow-[0_0_8px_var(--color-sky)]",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm font-semibold", item.read ? "text-body" : "text-white")}>
                      {item.title}
                    </p>
                    <p className="type-label">{item.body}</p>
                  </div>
                  <span className="type-label shrink-0 text-xs">{item.when}</span>
                </div>
              );

              return (
                <li key={item.id}>
                  {isTask ? (
                    <Link href={taskHref} className="block">
                      {content}
                    </Link>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function UserMenu({ panel, user, onLogout }: Pick<TopbarProps, "panel" | "user" | "onLogout">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("shell.userMenu")}
        className={cn(chip, "gap-2.5 rounded-full p-1 hover:bg-white/15 lg:rounded-button lg:pl-1.5 lg:pr-3")}
      >
        <Avatar name={user?.fullName ?? ""} tone={user?.avatarTone} />
        <span className="hidden min-w-0 text-left lg:block">
          <span className="block truncate text-[13px] font-semibold leading-[18px] text-white">
            {user?.fullName ?? " "}
          </span>
          <span className="block truncate text-xs leading-4 text-muted">{user?.subtitle ?? " "}</span>
        </span>
        <ChevronDown className="hidden size-4 text-muted lg:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem asChild>
          {panel === "admin" ? (
            <Link href="/admin/settings/">
              <Settings />
              {t("shell.settings")}
            </Link>
          ) : (
            <Link href="/me/profile/">
              <User />
              {t("shell.profile")}
            </Link>
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onLogout}>
          <LogOut />
          {t("nav.logOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 80px bar above the content: search ("/" focuses it), date, notifications, user menu. */
export function Topbar({ panel, user, notifications, onMarkAllRead, onLogout }: TopbarProps) {
  const searchRef = React.useRef<HTMLInputElement>(null);
  useSlashShortcut(searchRef);
  const placeholder = t(panel === "admin" ? "shell.searchAdmin" : "shell.searchEmployee");

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line-soft bg-navy/45 px-4 backdrop-blur-xl sm:px-6 lg:h-20 lg:gap-4 lg:px-8">
      {/* Mobile brand (the sidebar carries it from 1024px up) */}
      <Link href={homeRoute[panel]} className="flex min-w-0 items-center gap-2.5 lg:hidden">
        <BrandLogo size={36} />
        <span className="truncate text-[15px] font-bold text-white">{t("app.name")}</span>
      </Link>

      <form
        role="search"
        onSubmit={(event) => event.preventDefault()}
        className="hidden min-w-0 max-w-[380px] flex-1 md:block"
      >
        <Input
          ref={searchRef}
          type="search"
          aria-label={t("shell.searchLabel")}
          placeholder={placeholder}
          icon={<Search />}
          trailing={
            <kbd className="flex size-5 items-center justify-center rounded-[5px] border border-white/20 bg-white/5 font-sans text-[11px] text-muted">
              /
            </kbd>
          }
        />
      </form>

      <div className="ml-auto flex shrink-0 items-center gap-3">
        <p
          className={cn(
            chip,
            "tabular hidden gap-2 whitespace-nowrap px-3.5 text-sm font-semibold text-white sm:flex",
          )}
        >
          <CalendarDays className="size-4 text-muted" />
          {formatDate(today())}
        </p>
        <NotificationsButton panel={panel} notifications={notifications} onMarkAllRead={onMarkAllRead} />
        <UserMenu panel={panel} user={user} onLogout={onLogout} />
      </div>
    </header>
  );
}
