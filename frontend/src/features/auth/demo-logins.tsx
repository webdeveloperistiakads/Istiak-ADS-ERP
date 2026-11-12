"use client";

import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  demoAccounts,
  demoLoginsVisible,
  demoOtp,
  demoRoleLabels,
} from "@/lib/api/mock/data/demo-accounts";
import { t } from "@/lib/i18n";

interface DemoLoginsProps {
  /** Fills the login form; it must not sign in by itself. */
  onUse: (username: string, password: string) => void;
}

/** Dev-only card under the login form. Hidden outside mock mode or with the flag off. */
export function DemoLogins({ onUse }: DemoLoginsProps) {
  const visible = demoLoginsVisible(
    process.env.NEXT_PUBLIC_API_MODE,
    process.env.NEXT_PUBLIC_SHOW_DEMO_LOGINS,
  );
  if (!visible) return null;

  return (
    <section aria-labelledby="demo-logins-title" className="glass-tint mt-5 p-4">
      <h2 id="demo-logins-title" className="flex items-center gap-2 text-[13px] font-semibold text-white">
        <Info className="size-4 shrink-0 text-sky-text" />
        {t("auth.demo.title")}
      </h2>
      <p className="type-label mt-1 text-xs">{t("auth.demo.note")}</p>

      <ul className="mt-3 flex flex-col gap-2">
        {demoAccounts.map((account) => (
          <li
            key={account.username}
            className="flex items-center gap-3 rounded-button border border-white/10 bg-white/5 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="type-eyebrow">{t(demoRoleLabels[account.role])}</p>
              <p className="truncate font-mono text-xs text-white">{account.username}</p>
              <p className="truncate font-mono text-xs text-body">{account.password}</p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${t("auth.demo.use")} ${t(demoRoleLabels[account.role])}`}
              onClick={() => onUse(account.username, account.password)}
            >
              {t("auth.demo.use")}
            </Button>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex items-center justify-between gap-3 rounded-button border border-white/10 bg-white/5 px-3 py-2">
        <span className="type-eyebrow">{t("auth.demo.otp")}</span>
        <span className="font-mono text-sm text-white">{demoOtp}</span>
      </div>
    </section>
  );
}
