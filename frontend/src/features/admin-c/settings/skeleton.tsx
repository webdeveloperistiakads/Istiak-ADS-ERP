"use client";
import { GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { usePeople } from "@/lib/hooks/use-people";
import { useReducedMotion } from "@/lib/hooks/use-reduced-motion";
import { t } from "@/lib/i18n";
import type { AdminData } from "@/lib/api/admin-c-types";
import { cn } from "@/lib/utils";
import type { Employee } from "@/types";
import { useAdmin } from "../hooks";
import type { SettingsPageId } from "./pages";

/** The rough shape of each page's card, so loading never jumps or flashes blank. */
type Block =
  "logo" | "fields-1" | "fields-2" | "fields-3" | "fields-5" | "switches" | "note" | "row" | "table";

const SHAPES: Record<SettingsPageId, Block[]> = {
  company: ["logo", "fields-5"],
  "late-policy": ["fields-3", "row", "note"],
  stellar: ["note", "fields-2", "table"],
  "two-factor": ["row", "fields-1", "table"],
  "office-hours": ["fields-2"],
  "points-salary": ["fields-1"],
  notifications: ["switches"],
};

function Bar({ className, still }: { className?: string; still: boolean }) {
  return <div className={cn("rounded-button bg-white/[0.06]", !still && "skeleton-shimmer", className)} />;
}

function Fields({ count, still }: { count: number; still: boolean }) {
  return (
    <div className={cn("grid gap-4", count === 3 ? "sm:grid-cols-3" : count > 1 && "sm:grid-cols-2")}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={cn("space-y-2", count === 5 && index === 2 && "sm:col-span-2")}>
          <Bar still={still} className="h-3 w-24" />
          <Bar still={still} className="h-11 w-full" />
        </div>
      ))}
    </div>
  );
}

function SkeletonBlock({ block, still }: { block: Block; still: boolean }) {
  switch (block) {
    case "logo":
      return (
        <div className="flex items-center gap-3">
          <Bar still={still} className="size-12 rounded-full" />
          <Bar still={still} className="h-9 w-32" />
        </div>
      );
    case "fields-1":
      return <Fields count={1} still={still} />;
    case "fields-2":
      return <Fields count={2} still={still} />;
    case "fields-3":
      return <Fields count={3} still={still} />;
    case "fields-5":
      return <Fields count={5} still={still} />;
    case "switches":
      return (
        <div className="space-y-4">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex items-center justify-between gap-4">
              <Bar still={still} className="h-4 w-2/3" />
              <Bar still={still} className="h-6 w-11 rounded-full" />
            </div>
          ))}
        </div>
      );
    case "note":
      return <Bar still={still} className="h-12 w-full" />;
    case "row":
      return (
        <div className="flex items-center justify-between gap-4">
          <div className="w-1/2 space-y-2">
            <Bar still={still} className="h-4 w-3/4" />
            <Bar still={still} className="h-3 w-full" />
          </div>
          <Bar still={still} className="h-9 w-32" />
        </div>
      );
    case "table":
      return (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((index) => (
            <Bar key={index} still={still} className="h-10 w-full" />
          ))}
        </div>
      );
  }
}

/** A shimmering placeholder shaped like the page's card; still (no shimmer) with reduced motion. */
export function SettingsSkeleton({ page }: { page: SettingsPageId }) {
  const still = useReducedMotion();
  return (
    <GlassCard
      role="status"
      aria-busy
      aria-label={t("people.loading")}
      data-testid={"settings-skeleton-" + page}
      data-motion={still ? "reduced" : "full"}
      className="min-w-0"
    >
      <div className="mb-6 space-y-2">
        <Bar still={still} className="h-5 w-40" />
        <Bar still={still} className="h-3 w-2/3" />
      </div>
      <div className="space-y-5">
        {SHAPES[page].map((block, index) => (
          <SkeletonBlock key={index} block={block} still={still} />
        ))}
      </div>
      <div className="mt-6 flex justify-end">
        <Bar still={still} className="h-10 w-24" />
      </div>
    </GlassCard>
  );
}

/** Loaded content fades and slides up in; with reduced motion it simply appears. */
export function SettingsReveal({ page, children }: { page: SettingsPageId; children: React.ReactNode }) {
  const still = useReducedMotion();
  return (
    <div data-testid={"settings-page-" + page} className={cn("min-w-0", !still && "animate-settings-in")}>
      {children}
    </div>
  );
}

/** Admin data for one settings page: skeleton while it loads (the first time), then the page. */
export function AdminSettingsData({
  page,
  children,
}: {
  page: SettingsPageId;
  children: (admin: AdminData) => React.ReactNode;
}) {
  const admin = useAdmin();
  if (admin.error) return <QueryState error={admin.error} retry={() => void admin.refetch()} />;
  if (!admin.data) return <SettingsSkeleton page={page} />;
  return <SettingsReveal page={page}>{children(admin.data)}</SettingsReveal>;
}

/** Admin data plus the employee list (Employee 2FA). */
export function PeopleSettingsData({
  page,
  children,
}: {
  page: SettingsPageId;
  children: (admin: AdminData, employees: Employee[]) => React.ReactNode;
}) {
  const admin = useAdmin();
  const people = usePeople();
  const error = admin.error || people.employees.error;
  if (error)
    return (
      <QueryState
        error={error}
        retry={() => {
          void admin.refetch();
          people.retry();
        }}
      />
    );
  if (!admin.data || !people.employees.data) return <SettingsSkeleton page={page} />;
  return <SettingsReveal page={page}>{children(admin.data, people.employees.data)}</SettingsReveal>;
}
