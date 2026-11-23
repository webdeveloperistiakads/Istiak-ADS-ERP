"use client";

import * as React from "react";
import { SelectContent, SelectItem, SelectRoot, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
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
  emptyMessage?: string;
  action?: SelectOption;
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * The only dropdown in the app (native <select> is banned by ESLint, docs/process/rules.md).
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
  emptyMessage = "No options available",
  action,
  onCloseAutoFocus,
  ...props
}: SelectProps) {
  const [search, setSearch] = React.useState("");
  const searchable = options.length > 6;
  const visible = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    // Radix treats "" as "no value" and shows the placeholder.
    <SelectRoot
      value={value}
      onValueChange={onChange}
      name={name}
      disabled={disabled}
      onOpenChange={() => setSearch("")}
    >
      <SelectTrigger
        id={id}
        aria-label={props["aria-label"]}
        aria-invalid={invalid || undefined}
        className={className}
      >
        <SelectValue placeholder={placeholder}>
          {options.find((option) => option.value === value)?.label}
        </SelectValue>
      </SelectTrigger>
      <SelectContent onCloseAutoFocus={onCloseAutoFocus}>
        {searchable && (
          <Input
            aria-label="Search options"
            placeholder="Search..."
            value={search}
            className="mb-1"
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                event.currentTarget
                  .closest('[role="listbox"]')
                  ?.querySelector<HTMLElement>('[role="option"]:not([data-disabled])')
                  ?.focus();
              }
              if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation();
            }}
          />
        )}
        {visible.length === 0 && (
          <SelectItem value="__empty_select__" disabled>
            {options.length ? "No matches" : emptyMessage}
          </SelectItem>
        )}
        {/* Keep the selected item mounted: Radix otherwise moves focus out of the search input. */}
        {options
          .filter((option) => visible.includes(option) || option.value === value)
          .map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              hidden={!visible.includes(option)}
              disabled={option.disabled || !visible.includes(option)}
            >
              {option.label}
            </SelectItem>
          ))}
        {action && <SelectItem value={action.value}>{action.label}</SelectItem>}
      </SelectContent>
    </SelectRoot>
  );
}
