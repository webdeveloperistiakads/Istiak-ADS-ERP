"use client";

import * as React from "react";
import {
  SelectContent,
  SelectItem,
  SelectRoot,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { t } from "@/lib/i18n";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  /** Renders a hidden input for plain HTML forms. */
  name?: string;
  disabled?: boolean;
  invalid?: boolean;
  "aria-label"?: string;
  className?: string;
}

/**
 * The only dropdown in the app (native <select> is banned by ESLint, docs/rules.md).
 * Works with plain state and with React Hook Form's <Controller>.
 *
 *   <Select aria-label="Department" value={id} onChange={setId}
 *     options={departments.map((d) => ({ value: d.id, label: d.name }))} />
 */
export function Select({
  options,
  value,
  onChange,
  placeholder = t("common.selectPlaceholder"),
  id,
  name,
  disabled,
  invalid,
  className,
  ...props
}: SelectProps) {
  return (
    // Radix treats "" as "no value" and shows the placeholder.
    <SelectRoot value={value} onValueChange={onChange} name={name} disabled={disabled}>
      <SelectTrigger
        id={id}
        aria-label={props["aria-label"]}
        aria-invalid={invalid || undefined}
        className={className}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </SelectRoot>
  );
}
