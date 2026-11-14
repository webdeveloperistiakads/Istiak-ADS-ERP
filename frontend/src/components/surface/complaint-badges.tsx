import { Badge, type BadgeTone, StatusBadge } from "@/components/surface/badge";
import { t } from "@/lib/i18n";
import type { ComplaintResolution, ComplaintValidity } from "@/types";

const validityTones: Record<ComplaintValidity, BadgeTone> = {
  unassessed: "neutral",
  valid: "success",
  invalid: "danger",
};

/** Not assessed / Valid / Invalid, always with its text label. */
export function ValidityBadge({ validity }: { validity: ComplaintValidity }) {
  return <Badge tone={validityTones[validity]}>{t(`phase8.complaints.validity.${validity}`)}</Badge>;
}

/** Both status dimensions of a complaint side by side: progress, then validity. */
export function ComplaintBadges({
  resolution,
  validity,
}: {
  resolution: ComplaintResolution;
  validity: ComplaintValidity;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge kind="complaint" status={resolution} />
      <ValidityBadge validity={validity} />
    </span>
  );
}
