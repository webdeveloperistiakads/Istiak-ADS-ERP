import { LayoutDashboard, Palette, User } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/shell/brand-logo";
import { GlassCard } from "@/components/surface/glass-card";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

// PHASE 1 start page: links to what exists so far. Phase 2 replaces this with
// the redirect to /login (or to the signed-in user's dashboard).
export default function StartPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <GlassCard className="flex w-full max-w-[420px] flex-col items-center p-8 text-center">
        <BrandLogo size={56} />
        <h1 className="type-section mt-5">{t("app.fullName")}</h1>
        <p className="type-label mt-1">Phase 1 · Foundation</p>
        <div className="mt-6 flex w-full flex-col gap-2.5">
          <Button asChild>
            <Link href="/dev/design-system/">
              <Palette />
              Design system
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/admin/dashboard/">
              <LayoutDashboard />
              Admin shell
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/me/dashboard/">
              <User />
              Employee shell
            </Link>
          </Button>
        </div>
      </GlassCard>
    </main>
  );
}
