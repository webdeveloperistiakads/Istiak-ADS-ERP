"use client";

import { ToggleGroup } from "radix-ui";
import * as React from "react";
import { cn } from "@/lib/utils";

interface SegmentedControlProps<T extends string> {
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  "aria-label": string;
  size?: "sm" | "md";
  className?: string;
}

/** 2–4 exclusive choices: 7 days / 30 days, Kanban / Table, Weekly / Monthly. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
  ...props
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      // Radix sends "" when the active item is pressed again; keep one selected.
      onValueChange={(next) => next && onChange(next as T)}
      aria-label={props["aria-label"]}
      className={cn("well inline-flex max-w-full gap-1 overflow-x-auto rounded-xl p-1", className)}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={cn(
            "shrink-0 whitespace-nowrap rounded-lg border border-transparent px-4 text-[13px] font-semibold text-body transition-colors hover:text-white data-[state=on]:gloss data-[state=on]:border-white/30",
            size === "md" ? "h-9" : "h-7 px-3",
          )}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
