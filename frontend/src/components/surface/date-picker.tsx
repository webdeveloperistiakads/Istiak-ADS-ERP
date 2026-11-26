"use client";

import { CalendarDays } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { fieldClass } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { today } from "@/lib/clock";
import { formatDate, parseDate, toDateString } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { DateString } from "@/types";

interface DatePickerProps {
  /** `YYYY-MM-DD`, or "" for no date. */
  value: DateString;
  onChange: (value: DateString) => void;
  placeholder?: string;
  id?: string;
  min?: DateString;
  max?: DateString;
  disabled?: boolean;
  invalid?: boolean;
  "aria-label"?: string;
  className?: string;
}

/**
 * The only date input in the app (native date inputs are banned, docs/process/rules.md).
 * The pick is a draft until "Apply"; "Today" jumps to the current day.
 */
export function DatePicker({
  value,
  onChange,
  placeholder = t("common.pickDate"),
  id,
  min,
  max,
  disabled,
  invalid,
  className,
  ...props
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<Date | undefined>();
  const [month, setMonth] = React.useState<Date>(today());

  function handleOpenChange(next: boolean) {
    if (next) {
      const selected = value ? parseDate(value) : undefined;
      setDraft(selected);
      setMonth(selected ?? today());
    }
    setOpen(next);
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-label={props["aria-label"]}
        aria-invalid={invalid || undefined}
        className={cn(
          fieldClass,
          "flex items-center gap-2.5 px-3.5 text-left outline-none focus:border-sky focus:shadow-ring data-[state=open]:border-sky data-[state=open]:shadow-ring disabled:opacity-50",
          !value && "text-muted",
          className,
        )}
      >
        <CalendarDays className="size-[18px] shrink-0 text-muted" />
        <span className="tabular truncate">{value ? formatDate(value) : placeholder}</span>
      </PopoverTrigger>
      <PopoverContent className="w-[min(340px,calc(100vw-24px))]">
        <Calendar
          mode="single"
          selected={draft}
          onSelect={setDraft}
          month={month}
          onMonthChange={setMonth}
          disabled={[
            ...(min ? [{ before: parseDate(min) }] : []),
            ...(max ? [{ after: parseDate(max) }] : []),
          ]}
        />
        <div className="mt-3 flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(today());
              setMonth(today());
            }}
          >
            {t("common.today")}
          </Button>
          <Button
            size="sm"
            disabled={!draft}
            onClick={() => {
              if (draft) onChange(toDateString(draft));
              setOpen(false);
            }}
          >
            {t("common.apply")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
