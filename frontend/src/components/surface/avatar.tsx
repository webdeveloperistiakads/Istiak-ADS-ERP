import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AvatarTone } from "@/types";

// Soft gradient fill + matching ring, navy initials (as on the dashboard and tables).
const tones: Record<AvatarTone, string> = {
  sky: "from-[#bfe6fb] to-[#6dbdea] ring-[#8fd0f5]/60",
  lavender: "from-[#ddd6fe] to-[#a5b4fc] ring-[#c4b5fd]/60",
  mint: "from-[#a7f3d0] to-[#5eead4] ring-[#6ee7b7]/60",
  peach: "from-[#fed7aa] to-[#fdba74] ring-[#fdba74]/60",
  pink: "from-[#fbcfe8] to-[#f9a8d4] ring-[#f9a8d4]/60",
  slate: "from-[#e2e8f0] to-[#a8b5c8] ring-[#cbd5e1]/60",
  gold: "from-[#fde68a] to-[#fbbf24] ring-[#fcd34d]/70",
};

const sizes = {
  sm: "size-7 text-[10px] ring-1",
  md: "size-9 text-xs ring-2",
  lg: "size-12 text-sm ring-2",
  xl: "size-16 text-lg ring-[3px]",
};

interface AvatarProps {
  name: string;
  tone?: AvatarTone;
  size?: keyof typeof sizes;
  className?: string;
}

/** Decorative: always render the person's name next to it. */
export function Avatar({ name, tone = "sky", size = "md", className }: AvatarProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full bg-gradient-to-br font-bold text-navy shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_2px_6px_rgba(2,8,24,0.45)]",
        tones[tone],
        sizes[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
