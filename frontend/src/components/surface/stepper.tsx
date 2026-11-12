"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";

export function Stepper({
  id,
  value,
  onChange,
  max = 100,
}: {
  id: string;
  value: number;
  onChange: (n: number) => void;
  max?: number;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Button
        size="icon-sm"
        variant="secondary"
        aria-label={t("work.decrement")}
        disabled={value <= 1}
        onClick={() => onChange(Math.max(1, value - 1))}
      >
        −
      </Button>
      <Input
        className="min-w-0"
        id={id}
        type="number"
        min={1}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <Button
        size="icon-sm"
        variant="secondary"
        aria-label={t("work.increment")}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </Button>
    </div>
  );
}
