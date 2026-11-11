"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ShellStatus, UserRole } from "@/types";
import { bottomNav, isActiveRoute } from "./nav";
import { SidebarNav } from "./sidebar";

interface MobileBottomNavProps {
  panel: UserRole;
  status?: ShellStatus;
  onLogout: () => void;
}

const tab =
  "flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted transition-colors";

/** Bottom tab bar below 1024px: four shortcuts + "More" (the full menu in a sheet). */
export function MobileBottomNav({ panel, status, onLogout }: MobileBottomNavProps) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const items = bottomNav[panel];
  const onShortcut = items.some((item) => isActiveRoute(pathname, item.href));

  return (
    <nav
      aria-label={t("nav.primary")}
      className="fixed inset-x-0 bottom-0 z-30 flex h-[72px] border-t border-line-soft bg-navy/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
    >
      {items.map((item) => {
        const active = isActiveRoute(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(tab, active && "text-white")}
          >
            <Icon
              className={cn("size-[22px]", active && "text-sky drop-shadow-[0_0_8px_rgba(71,172,228,0.7)]")}
            />
            <span className="max-w-full truncate px-1">{t(item.label)}</span>
          </Link>
        );
      })}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger className={cn(tab, !onShortcut && "text-white")}>
          <Menu className={cn("size-[22px]", !onShortcut && "text-sky")} />
          {t("nav.more")}
        </DialogTrigger>
        <DialogContent variant="sheet" title={t("nav.allPages")}>
          <SidebarNav
            panel={panel}
            status={status}
            onNavigate={() => setOpen(false)}
            onLogout={() => {
              setOpen(false);
              onLogout();
            }}
          />
        </DialogContent>
      </Dialog>
    </nav>
  );
}
