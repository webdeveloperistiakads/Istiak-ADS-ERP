import Image from "next/image";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The logo file from public/, used exactly as uploaded: never recolored,
 * redrawn or cropped. Only the navy tile around it is ours.
 */
export function BrandLogo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl border border-line bg-navy shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_6px_18px_-6px_rgba(71,172,228,0.5)]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <Image
        src="/logo.png"
        alt={t("app.logoAlt")}
        width={Math.round(size * 0.68)}
        height={Math.round(size * 0.68)}
        priority
      />
    </span>
  );
}
