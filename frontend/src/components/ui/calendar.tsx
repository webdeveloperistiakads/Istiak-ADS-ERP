"use client";

import { DayPicker, type DayPickerProps } from "@daypicker/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { today } from "@/lib/clock";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const navButton =
  "flex size-9 items-center justify-center rounded-button border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/15";

/** Month grid: Sunday first, today outlined in sky, selected day on sky gloss. */
function Calendar({ className, classNames, ...props }: DayPickerProps) {
  return (
    <DayPicker
      today={today()}
      weekStartsOn={0}
      showOutsideDays
      fixedWeeks={false}
      formatters={{
        formatWeekdayName: (date) => date.toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2),
      }}
      labels={{
        labelPrevious: () => t("common.previousMonth"),
        labelNext: () => t("common.nextMonth"),
      }}
      className={cn("w-full", className)}
      classNames={{
        months: "relative",
        month_caption: "flex h-9 items-center justify-center",
        caption_label: "type-card text-[15px]",
        nav: "absolute inset-x-0 top-0 flex justify-between",
        button_previous: navButton,
        button_next: navButton,
        month_grid: "mt-3 w-full border-collapse",
        weekday: "h-8 text-center text-[11px] font-semibold text-muted",
        day: "p-0.5 text-center",
        day_button:
          "tabular mx-auto flex h-9 w-full max-w-11 items-center justify-center rounded-button border border-transparent text-sm text-white transition-colors hover:bg-sky-soft",
        today: "[&>button]:border-sky/70 [&>button]:bg-well",
        selected:
          "[&>button]:gloss [&>button]:border-white/30 [&>button]:font-semibold [&>button]:hover:brightness-110",
        outside: "[&>button]:text-muted/60",
        disabled: "[&>button]:pointer-events-none [&>button]:opacity-40",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />,
      }}
      {...props}
    />
  );
}

export { Calendar };
