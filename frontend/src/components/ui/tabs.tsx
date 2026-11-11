"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import * as React from "react";
import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

/** Vertical list = the Settings side menu; horizontal = underlined tabs. */
function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "flex gap-1 data-[orientation=horizontal]:border-b data-[orientation=horizontal]:border-line-soft data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "flex items-center gap-2 whitespace-nowrap text-sm font-medium text-muted transition-colors hover:text-white data-[state=active]:text-white",
        "data-[orientation=horizontal]:-mb-px data-[orientation=horizontal]:border-b-2 data-[orientation=horizontal]:border-transparent data-[orientation=horizontal]:px-3 data-[orientation=horizontal]:py-2.5 data-[orientation=horizontal]:data-[state=active]:border-sky",
        "data-[orientation=vertical]:h-10 data-[orientation=vertical]:rounded-button data-[orientation=vertical]:border data-[orientation=vertical]:border-transparent data-[orientation=vertical]:px-3 data-[orientation=vertical]:text-left data-[orientation=vertical]:hover:bg-white/5 data-[orientation=vertical]:data-[state=active]:border-sky/40 data-[orientation=vertical]:data-[state=active]:bg-sky-soft",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("outline-none", className)} {...props} />;
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
