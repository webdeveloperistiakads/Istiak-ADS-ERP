"use client";
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ImageUp } from "lucide-react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import { logoFileProblem } from "@/lib/branding/logo-rules";
import { useBranding, useSetBranding } from "@/lib/hooks/use-branding";
import { t } from "@/lib/i18n";

const errorText = (error: unknown) => (error instanceof Error && error.message) || t("auth.genericError");

/** Upload / replace / remove the company logo. Every logo on screen updates as soon as it is saved. */
export function LogoControls() {
  const branding = useBranding();
  const setBranding = useSetBranding();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const onError = (failure: unknown) => {
    setError(errorText(failure));
    toast({ title: errorText(failure), tone: "danger" });
  };
  const upload = useMutation({
    mutationFn: (file: File) => api.branding.uploadLogo(file),
    onSuccess: (result) => {
      setBranding(result);
      toast({ title: t("adminC.logoUploaded"), tone: "success" });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.branding.removeLogo(),
    onSuccess: (result) => {
      setBranding(result);
      toast({ title: t("adminC.logoRemoved"), tone: "success" });
    },
    onError,
  });
  const busy = upload.isPending || remove.isPending;

  async function pick(file: File) {
    setError("");
    const problem = await logoFileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    upload.mutate(file);
  }

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-3">
        <BrandLogo size={48} />
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = ""; // picking the same file again still triggers a change
            if (file) void pick(file);
          }}
        />
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <ImageUp />
          {upload.isPending
            ? t("adminC.logoUploading")
            : t(branding.data?.logoUrl ? "adminC.replaceLogo" : "adminC.uploadLogo")}
        </Button>
        {branding.data?.logoUrl && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => remove.mutate()}>
            {remove.isPending ? t("adminC.saving") : t("adminC.removeLogo")}
          </Button>
        )}
      </div>
      <p className="type-label mt-3 text-xs">{t("adminC.logoHint")}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}
