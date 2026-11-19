"use client";

import Image from "next/image";
import { useBranding } from "@/lib/hooks/use-branding";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The company logo, never recolored, redrawn or cropped. Signed in, it is the logo uploaded in
 * Settings (versioned URL, so a new upload shows at once); otherwise the built-in resized copies
 * (logo-256 / logo-512, made by scripts/resize-logo.mjs). Only the navy tile around it is ours.
 */
export function BrandLogo({ size = 40, className }: { size?: number; className?: string }) {
  const { data } = useBranding();
  const inner = Math.round(size * 0.68);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl border border-line bg-navy shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_6px_18px_-6px_rgba(71,172,228,0.5)]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {data?.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- static export: private, versioned API image
        <img
          src={data.logoUrl}
          alt={t("app.logoAlt")}
          width={inner}
          height={inner}
          className="object-contain"
        />
      ) : (
        <Image
          src={size > 128 ? "/logo-512.png" : "/logo-256.png"}
          alt={t("app.logoAlt")}
          width={inner}
          height={inner}
          priority
        />
      )}
    </span>
  );
}
