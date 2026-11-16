import { Badge, type BadgeTone } from "@/components/surface/badge";
import type { Decision } from "@/lib/api/phase8-types";
import { t } from "@/lib/i18n";

const tones: Record<Decision, BadgeTone> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
};

/** Pending / Approved / Rejected, always with its text label. */
export function DecisionBadge({ status, className }: { status: Decision; className?: string }) {
  return (
    <Badge tone={tones[status]} className={className}>
      {t(`phase8.kpi.${status}`)}
    </Badge>
  );
}
