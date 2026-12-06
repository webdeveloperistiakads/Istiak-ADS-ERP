import * as React from "react";
import { cn } from "@/lib/utils";

export const BRAND = "Istiak AI";

/** The name "Istiak AI" in the bold script brand font. Use it only for the name itself. */
export function BrandName({ className }: { className?: string }) {
  return <span className={cn("brand-name", className)}>{BRAND}</span>;
}

/** Shows `text` with every "Istiak AI" in it drawn in the brand font. */
export function withBrand(text: string): React.ReactNode {
  const parts = text.split(BRAND);
  if (parts.length === 1) return text;
  return parts.flatMap((part, index) =>
    index === 0 ? [part] : [<BrandName key={index} />, part],
  );
}
