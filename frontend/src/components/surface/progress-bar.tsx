import { cn } from "@/lib/utils";

const fills = {
  sky: "from-[#8fd0f5] to-sky",
  success: "from-[#4ade80] to-success",
  warning: "from-[#fbbf24] to-warning",
  danger: "from-[#f87171] to-danger",
};

interface ProgressBarProps {
  /** 0–100. */
  value: number;
  tone?: keyof typeof fills;
  /** Accessible name, e.g. "Present today". */
  label: string;
  size?: "sm" | "md";
  className?: string;
}

export function ProgressBar({ value, tone = "sky", label, size = "sm", className }: ProgressBarProps) {
  const percent = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={cn(
        "w-full overflow-hidden rounded-full bg-white/10 shadow-[inset_0_1px_2px_rgba(2,8,24,0.5)]",
        size === "sm" ? "h-1.5" : "h-2.5",
        className,
      )}
    >
      <div
        className={cn("h-full rounded-full bg-gradient-to-r", fills[tone])}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
