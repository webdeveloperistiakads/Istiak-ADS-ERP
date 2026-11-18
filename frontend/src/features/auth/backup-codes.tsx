"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, Download, TriangleAlert } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { t } from "@/lib/i18n";
import { AuthScreen, FormError } from "./auth-screen";
import { authErrorMessage, useBackupCodes, useFinishOnboarding } from "./hooks";
import { backupConfirmSchema, type BackupConfirmValues } from "./schemas";

export function BackupCodes() {
  const { data: codes = [] } = useBackupCodes();
  const finish = useFinishOnboarding();
  return (
    <AuthScreen step={3} title={t("auth.backup.title")} description={t("auth.backup.subtitle")} wide>
      <BackupCodesPanel
        codes={codes}
        pending={finish.isPending}
        error={authErrorMessage(finish.error, "setup")}
        submitLabel={t("auth.backup.submit")}
        onSubmit={() => finish.mutate()}
      />
    </AuthScreen>
  );
}

/** The eight codes, copy/download and the "I saved them" box; shared with "Change authenticator". */
export function BackupCodesPanel({
  codes,
  pending,
  error,
  submitLabel,
  onSubmit,
}: {
  codes: string[];
  pending: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: () => void;
}) {
  const toast = useToast();
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<BackupConfirmValues>({
    resolver: zodResolver(backupConfirmSchema),
    defaultValues: { saved: false },
  });

  const asText = () => [t("auth.backup.fileTitle"), t("auth.backup.fileNote"), "", ...codes].join("\n");

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      toast({ title: t("auth.backup.copied"), tone: "success" });
    } catch {
      toast({ title: t("auth.setup.copyFailed"), tone: "danger" });
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([asText()], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "istiak-ads-backup-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <form noValidate onSubmit={handleSubmit(() => onSubmit())} className="flex flex-col gap-4">
      <p className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-[13px] leading-5 text-warning-text">
        <TriangleAlert className="mt-0.5 size-[18px] shrink-0" />
        <span>
          <strong className="font-semibold text-white">{t("auth.backup.warningStrong")}</strong>
          {t("auth.backup.warning")}
        </span>
      </p>

      <ol className="grid grid-cols-2 gap-2.5">
        {codes.map((code, index) => (
          <li key={code} className="well flex h-10 items-center gap-3 px-3">
            <span aria-hidden className="tabular text-[11px] text-muted">
              {String(index + 1).padStart(2, "0")}
            </span>
            <code className="truncate font-mono text-[13px] font-semibold tracking-wider text-white">{code}</code>
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={copyAll} disabled={!codes.length}>
          <Copy />
          {t("auth.backup.copyAll")}
        </Button>
        <Button variant="secondary" onClick={download} disabled={!codes.length}>
          <Download />
          {t("auth.backup.download")}
        </Button>
      </div>

      <label className="flex items-center gap-2.5 text-[13px] text-body">
        <Controller
          control={control}
          name="saved"
          render={({ field }) => (
            <Checkbox
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              aria-invalid={errors.saved ? true : undefined}
            />
          )}
        />
        {t("auth.backup.confirm")}
      </label>
      <FormError>{errors.saved?.message ?? error}</FormError>

      <Button type="submit" size="lg" disabled={pending || !codes.length} className="w-full">
        {submitLabel}
      </Button>
    </form>
  );
}
