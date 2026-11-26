import * as React from "react";
import { cn } from "@/lib/utils";
import { ProgressBar } from "./progress-bar";

const surfaces = {
  glass: "glass",
  strong: "glass-strong",
  tint: "glass-tint",
};

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: keyof typeof surfaces;
  /** Card padding: 20 for stat cards, 22 (default) for content cards, 0 for tables. */
  padding?: "none" | "sm" | "md";
}

export function GlassCard({ surface = "glass", padding = "md", className, ...props }: GlassCardProps) {
  return (
    <div
      className={cn(
        "min-w-0",
        surfaces[surface],
        padding === "md" && "p-[22px]",
        padding === "sm" && "p-5",
        className,
      )}
      {...props}
    />
  );
}

interface CardHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Right side: a ghost link, segmented control or badge. */
  action?: React.ReactNode;
  className?: string;
}

export function CardHeader({ title, subtitle, action, className }: CardHeaderProps) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-start justify-between gap-3 sm:gap-4", className)}>
      <div className="min-w-0">
        <h2 className="type-card">{title}</h2>
        {subtitle && <p className="type-label">{subtitle}</p>}
      </div>
      {action && <div className="min-w-0 max-w-full shrink-0">{action}</div>}
    </div>
  );
}

const iconTones = {
  success: "bg-success/15 text-success-text border-success/30",
  warning: "bg-warning/15 text-warning-text border-warning/30",
  danger: "bg-danger/15 text-danger-text border-danger/30",
  info: "bg-sky/15 text-sky-text border-sky/30",
};
const trendTones = {
  success: "text-success-text",
  warning: "text-warning-text",
  danger: "text-danger-text",
  info: "text-sky-text",
  muted: "text-body",
};

interface StatCardProps {
  icon: React.ReactNode;
  tone?: keyof typeof iconTones;
  label: string;
  /** Main figure, e.g. "24" or "46h". */
  value: React.ReactNode;
  /** Smaller figure after the value, e.g. "/ 27" or "30m". */
  valueSuffix?: React.ReactNode;
  /** Top-right note, e.g. "▲ 2 vs yesterday" or "4 overdue". */
  trend?: React.ReactNode;
  trendTone?: keyof typeof trendTones;
  hint?: React.ReactNode;
  /** 0–100; draws a progress bar instead of the hint line. */
  progress?: number;
  className?: string;
}

export function StatCard({
  icon,
  tone = "info",
  label,
  value,
  valueSuffix,
  trend,
  trendTone = "muted",
  hint,
  progress,
  className,
}: StatCardProps) {
  return (
    <GlassCard padding="sm" className={cn("flex min-h-[180px] flex-col", className)}>
      <div className="flex items-center justify-between gap-3">
        <span
          className={cn(
            "flex size-10 items-center justify-center rounded-button border [&_svg]:size-5",
            iconTones[tone],
          )}
        >
          {icon}
        </span>
        {trend && <span className={cn("tabular text-xs font-semibold", trendTones[trendTone])}>{trend}</span>}
      </div>
      <p className="type-label mt-5 text-body">{label}</p>
      <p className="tabular mt-0.5 flex items-baseline gap-2 text-[30px] font-bold leading-9 tracking-tight text-white">
        {value}
        {valueSuffix && <span className="text-base font-medium text-muted">{valueSuffix}</span>}
      </p>
      <div className="mt-auto pt-4">
        {progress !== undefined ? (
          <ProgressBar value={progress} tone="success" label={label} />
        ) : (
          hint && <p className="type-label">{hint}</p>
        )}
      </div>
    </GlassCard>
  );
}
