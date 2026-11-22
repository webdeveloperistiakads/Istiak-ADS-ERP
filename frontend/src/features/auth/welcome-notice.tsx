"use client";

import { ArrowRight, KeyRound, Lock } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { authRoutes } from "@/lib/auth/guard";
import { t } from "@/lib/i18n";
import { AuthScreen, IconTile } from "./auth-screen";
import { useSession, useTwoFactorEnabled } from "./hooks";

const steps = ["auth.welcome.step1", "auth.welcome.step2", "auth.welcome.step3"] as const;

/** Small numbered sky circle used in step lists. */
export function StepNumber({ children }: { children: React.ReactNode }) {
  return (
    <span className="gloss tabular flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold">
      {children}
    </span>
  );
}

export function WelcomeNotice() {
  const { data: user } = useSession();
  const firstName = user?.fullName.split(" ")[0] ?? "";
  // Without 2-step verification the new password is the only step.
  const shown = useTwoFactorEnabled() ? steps : steps.slice(0, 1);

  return (
    <AuthScreen
      mark={
        <IconTile>
          <KeyRound />
        </IconTile>
      }
      title={t("auth.welcome.title", { name: firstName })}
      description={t("auth.welcome.body")}
      footer={
        <span className="inline-flex items-center gap-2">
          <Lock className="size-3.5" />
          {t("auth.welcome.note")}
        </span>
      }
    >
      <div className="rounded-xl border border-line bg-white/10 px-[18px] py-4">
        <p className="type-eyebrow">{t("auth.welcome.nextTitle")}</p>
        <ol className="mt-3 flex flex-col gap-3">
          {shown.map((key, index) => (
            <li key={key} className="flex items-center gap-3 text-sm text-body">
              <StepNumber>{index + 1}</StepNumber>
              {t(key)}
            </li>
          ))}
        </ol>
      </div>
      <Button asChild size="lg" className="mt-6 w-full">
        <Link href={authRoutes.newPassword}>
          {t("auth.welcome.submit")}
          <ArrowRight />
        </Link>
      </Button>
    </AuthScreen>
  );
}
