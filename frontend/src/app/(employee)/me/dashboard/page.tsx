import { LayoutDashboard } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shell/app-shell";
import { EmptyState } from "@/components/surface/empty-state";
import { GlassCard } from "@/components/surface/glass-card";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("nav.myDashboard") };

// PHASE 1 placeholder so the employee shell can be checked. Phase 6 builds the dashboard.
export default function EmployeeDashboardPage() {
  return (
    <>
      <PageHeader title={t("nav.myDashboard")} />
      <GlassCard>
        <EmptyState
          icon={<LayoutDashboard />}
          title={t("placeholder.notBuiltTitle")}
          description={t("placeholder.employeeDashboardBody")}
          action={
            <Button asChild variant="secondary">
              <Link href="/dev/design-system/">{t("placeholder.openDesignSystem")}</Link>
            </Button>
          }
        />
      </GlassCard>
    </>
  );
}
