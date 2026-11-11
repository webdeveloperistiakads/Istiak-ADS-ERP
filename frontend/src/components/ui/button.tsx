import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-button font-semibold transition-[filter,background-color,box-shadow,transform,border-color] duration-150 disabled:pointer-events-none aria-disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Navy text on sky gloss
        primary:
          "gloss border border-white/30 hover:brightness-110 hover:shadow-[var(--shadow-gloss),0_0_0_4px_rgba(71,172,228,0.18)] active:translate-y-px active:brightness-90 active:shadow-[inset_0_2px_4px_rgba(11,26,55,0.35)] disabled:border-white/10 disabled:bg-none disabled:bg-white/10 disabled:text-muted/60 disabled:shadow-none",
        secondary:
          "border border-white/20 bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(2,8,24,0.45)] hover:border-white/30 hover:bg-white/15 active:translate-y-px active:bg-white/5 active:shadow-[inset_0_2px_4px_rgba(2,8,24,0.5)] disabled:border-white/10 disabled:bg-white/5 disabled:text-muted/50 disabled:shadow-none",
        ghost:
          "text-sky-text hover:bg-sky-soft active:bg-sky/25 disabled:text-muted/50",
        danger:
          "border border-danger/50 bg-danger/20 text-danger-text shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(2,8,24,0.45)] hover:border-danger/70 hover:bg-danger/30 hover:shadow-[0_0_0_4px_rgba(239,68,68,0.18)] active:translate-y-px active:bg-danger/15 disabled:border-white/10 disabled:bg-white/5 disabled:text-muted/50 disabled:shadow-none",
      },
      size: {
        sm: "h-9 px-3.5 text-[13px] [&_svg]:size-4",
        md: "h-11 px-[18px] text-sm [&_svg]:size-[18px]",
        lg: "h-[52px] px-6 text-base [&_svg]:size-5",
        "icon-sm": "size-9 [&_svg]:size-4",
        icon: "size-11 [&_svg]:size-[18px]",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

/** Icon-only buttons (size "icon" / "icon-sm") must pass `aria-label`. */
function Button({ className, variant, size, asChild, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
