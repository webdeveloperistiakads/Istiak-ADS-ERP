"use client";

import { Copy, Printer } from "lucide-react";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { apiMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";

export function LoginSlip({ username, password }: { username: string; password: string }) {
  const toast = useToast();
  const text = `${t("app.fullName")}\n${t("employeeForm.user")} ${username}\n${t("employeeForm.pass")} ${password}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: t("employeeForm.copied"), tone: "success" });
    } catch {
      toast({ title: t("employeeForm.copyFailed"), tone: "danger" });
    }
  }

  function print() {
    const popup = window.open("", "_blank", "width=520,height=420");
    if (!popup) return;
    popup.document.title = t("employeeForm.loginSlip");
    const content = popup.document.createElement("pre");
    content.textContent = text;
    popup.document.body.appendChild(content);
    popup.addEventListener("afterprint", () => popup.close());
    popup.print();
  }

  return (
    <GlassCard>
      <CardHeader title={t("employeeForm.loginSlip")} />
      <div className="well break-all px-3 py-3 font-mono text-xs">
        <p>
          <span className="text-muted">{t("employeeForm.user")} </span>
          {username || "—"}
        </p>
        <p className="mt-1">
          <span className="text-muted">{t("employeeForm.pass")} </span>
          {password || "—"}
        </p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" disabled={!username || !password} onClick={copy}>
          <Copy />
          {t("employeeForm.copy")}
        </Button>
        <Button variant="secondary" size="sm" disabled={!username || !password} onClick={print}>
          <Printer />
          {t("employeeForm.print")}
        </Button>
      </div>
      <p className="type-label mt-3 text-xs">{t("employeeForm.slipNote")}</p>
      {apiMode === "mock" && <p className="type-label mt-2 text-xs">{t("employeeForm.mockNote")}</p>}
    </GlassCard>
  );
}
