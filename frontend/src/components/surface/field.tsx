"use client";

import { Eye, EyeOff, Lock } from "lucide-react";
import * as React from "react";
import { Input, type InputProps } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface FieldProps {
  label: string;
  /** Must match the control's `id`. */
  htmlFor: string;
  required?: boolean;
  hint?: React.ReactNode;
  /** Replaces the hint and is announced to screen readers. */
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** Label + control + hint/error. Give the control `aria-describedby={`${id}-note`}`. */
export function Field({ label, htmlFor, required, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium leading-[18px] text-white">
        {label}
        {required && (
          <span className="text-danger-text" title={t("common.required")}>
            {" *"}
          </span>
        )}
      </label>
      {children}
      {(error || hint) && (
        <p
          id={`${htmlFor}-note`}
          role={error ? "alert" : undefined}
          className={cn("type-label text-xs", error && "text-danger-text")}
        >
          {error || hint}
        </p>
      )}
    </div>
  );
}

/** Password field with the Show / Hide control from the design. */
export function PasswordInput(props: Omit<InputProps, "type" | "trailing">) {
  const [visible, setVisible] = React.useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Input
      icon={<Lock />}
      {...props}
      type={visible ? "text" : "password"}
      trailing={
        <button
          type="button"
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
          className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-semibold text-sky-text hover:text-white"
        >
          <Icon className="size-4" />
          {visible ? t("common.hide") : t("common.show")}
        </button>
      }
    />
  );
}
