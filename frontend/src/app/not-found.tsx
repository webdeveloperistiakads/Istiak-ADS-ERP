import type { Metadata } from "next";
import { Compass } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/surface/empty-state";
import { GlassCard } from "@/components/surface/glass-card";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("notFound.title"), description: t("notFound.body") };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <GlassCard className="w-full max-w-[460px]">
        <EmptyState
          icon={<Compass />}
          title={t("notFound.title")}
          description={t("notFound.body")}
          action={
            <Button asChild>
              <Link href="/">{t("notFound.backHome")}</Link>
            </Button>
          }
        />
      </GlassCard>
    </main>
  );
}
