"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar } from "@/components/surface/avatar";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";

export function Person({ employee, department }: {
  employee?: Employee; department?: string
}) {
  return employee ? <div className="flex items-center gap-3 py-2">
    <Avatar name={employee.fullName} tone={employee.avatarTone} />
    <div>
      <p className="font-semibold text-white">
        {employee.fullName}
      </p>
      {department && <p className="type-label text-xs">
        {department}
      </p>}
    </div>
  </div> : <span>—</span>;
}

export function CheckField({ id, label, checked, onChange }: {
  id: string; label: string; checked: boolean; onChange: (value: boolean) => void
}) {
  return <label htmlFor={id} className="flex items-center gap-2 text-xs text-body">
    <Checkbox
      id={id}
      checked={checked}
      onCheckedChange={(v) => onChange(v === true)}
    />
    {label}
  </label>;
}

export function Stepper({ id, value, onChange, max = 100 }: {
  id: string; value: number; onChange: (n: number) => void; max?: number
}) {
  return <div className="flex min-w-0 items-center gap-2">
    <Button
      size="icon-sm"
      variant="secondary"
      aria-label={t("work.decrement")}
      disabled={value <= 1}
      onClick={() => onChange(Math.max(1, value - 1))}
    >−</Button>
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
    >+</Button>
  </div>;
}
