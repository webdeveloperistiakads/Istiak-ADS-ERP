import * as React from "react";
import { cn } from "@/lib/utils";

/** Shared field look: 44px recessed well, sky focus ring, red when `aria-invalid`. */
export const fieldClass =
  "well h-11 w-full text-sm text-white transition-[border-color,box-shadow] duration-150 focus-within:border-sky focus-within:shadow-ring focus-within:outline-none aria-invalid:border-danger aria-invalid:shadow-ring-danger has-aria-invalid:border-danger has-aria-invalid:shadow-ring-danger";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Leading icon. */
  icon?: React.ReactNode;
  /** Trailing content inside the field (unit, "Show" button, shortcut hint). */
  trailing?: React.ReactNode;
  ref?: React.Ref<HTMLInputElement>;
}

function Input({ className, icon, trailing, readOnly, disabled, ...props }: InputProps) {
  return (
    <div
      className={cn(
        fieldClass,
        "flex items-center gap-2.5 px-3.5",
        readOnly &&
          "border-dashed border-white/20 bg-white/5 text-body shadow-none focus-within:border-white/30 focus-within:shadow-none",
        disabled && "opacity-50",
        className,
      )}
    >
      {icon && <span className="flex shrink-0 text-muted [&_svg]:size-[18px]">{icon}</span>}
      <input
        readOnly={readOnly}
        disabled={disabled}
        className="h-full min-w-0 flex-1 bg-transparent text-inherit outline-none disabled:cursor-not-allowed"
        {...props}
      />
      {trailing && <span className="flex shrink-0 items-center text-[13px] text-muted">{trailing}</span>}
    </div>
  );
}

function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        fieldClass,
        "block h-auto min-h-24 px-3.5 py-2.5 leading-[22px] focus:border-sky focus:shadow-ring focus:outline-none",
        className,
      )}
      {...props}
    />
  );
}

export { Input, Textarea };
