"use client";

import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/surface/glass-card";
import { t } from "@/lib/i18n";

export function QueryState({ error, retry }: { error?: unknown; retry?: () => void }) {
  return (
    <GlassCard role={error ? "alert" : "status"}>
      <p>{t(error ? "people.error" : "people.loading")}</p>
      {Boolean(error) && retry && (
        <Button className="mt-4" variant="secondary" onClick={retry}>
          {t("people.retry")}
        </Button>
      )}
    </GlassCard>
  );
}
