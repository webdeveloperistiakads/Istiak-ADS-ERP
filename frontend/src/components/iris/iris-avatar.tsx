import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/** Istiak AI mark used in the launcher, panel header, bubbles and full-page welcome. */
export function IrisAvatar({
  size = "md",
  className,
  thinking = false,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
  /** A soft rotating gradient ring while Istiak AI works on an answer. */
  thinking?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full border border-white/30 bg-gradient-to-br from-sky via-sky/70 to-[#6f5cf6] text-navy shadow-[0_0_0_4px_rgba(71,172,228,0.12),0_8px_20px_-8px_rgba(71,172,228,0.75)]",
        size === "sm" && "size-7 [&_svg]:size-3.5",
        size === "md" && "size-9 [&_svg]:size-[18px]",
        size === "lg" && "size-14 [&_svg]:size-6",
        thinking && "iris-ring",
        className,
      )}
    >
      <Sparkles strokeWidth={2.4} />
    </span>
  );
}
