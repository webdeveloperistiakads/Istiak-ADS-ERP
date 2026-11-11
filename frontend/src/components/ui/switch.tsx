"use client";

import { Switch as SwitchPrimitive } from "radix-ui";
import * as React from "react";
import { cn } from "@/lib/utils";

/** Toggle for binary settings. Pass `aria-label` or pair with a <label htmlFor>. */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-white/20 bg-well p-0.5 shadow-[inset_0_1px_2px_rgba(2,8,24,0.5)] transition-colors data-[state=checked]:border-white/30 data-[state=checked]:bg-sky disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-[22px] rounded-full bg-white shadow-[0_1px_3px_rgba(2,8,24,0.5)] transition-transform data-[state=checked]:translate-x-5" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
