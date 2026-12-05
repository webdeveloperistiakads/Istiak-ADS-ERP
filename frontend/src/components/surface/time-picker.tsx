"use client";

import { useState } from "react";
import { Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fieldClass } from "@/components/ui/input";
import { Select } from "./select";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Reuses the date picker's draft/apply pattern; native time inputs are banned. */
export function TimePicker({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const options = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      value: String(i).padStart(2, "0"),
      label: String(i).padStart(2, "0"),
    }));
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(value || "00:00");
        setOpen(next);
      }}
    >
      <PopoverTrigger
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-note`}
        className={cn(fieldClass, "flex items-center gap-2 px-3.5 text-left")}
      >
        <Clock3 className="size-4 text-muted" />
        {formatTime(value)}
      </PopoverTrigger>
      <PopoverContent className="w-64 p-4">
        <div className="mb-3 grid grid-cols-2 gap-3">
          <Select
            aria-label={t("employeeForm.hoursUnit")}
            value={draft.slice(0, 2)}
            options={options(24)}
            onChange={(hour) => setDraft(`${hour}:${draft.slice(3)}`)}
          />
          <Select
            aria-label={t("employeeForm.minutes")}
            value={draft.slice(3)}
            options={options(60)}
            onChange={(minute) => setDraft(`${draft.slice(0, 2)}:${minute}`)}
          />
        </div>
        <Button
          className="w-full"
          size="sm"
          onClick={() => {
            onChange(draft);
            setOpen(false);
          }}
        >
          {t("common.apply")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
