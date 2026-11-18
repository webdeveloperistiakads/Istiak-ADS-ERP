"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Copy } from "lucide-react";
import dynamic from "next/dynamic";
import { Controller, useForm } from "react-hook-form";
import { OtpInput } from "@/components/surface/otp-input";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { apiMode } from "@/lib/api/client";
import { twoFactorQrUrl } from "@/lib/api/http/http-adapter";
import { t } from "@/lib/i18n";
import type { TwoFactorSetup as SetupData } from "@/types";
import { AuthScreen, FormError } from "./auth-screen";
import { authErrorMessage, useConfirmTwoFactor, useTwoFactorSetup } from "./hooks";
import { otpSchema, type OtpValues } from "./schemas";
import { StepNumber } from "./welcome-notice";

const MockQr = dynamic(() => import("./mock-qr").then((m) => m.MockQr), { ssr: false });

export function TwoFactorSetup() {
  const { data: setup } = useTwoFactorSetup();
  const confirm = useConfirmTwoFactor();
  return (
    <AuthScreen step={2} title={t("auth.setup.title")} wide>
      <TwoFactorSetupPanel
        setup={setup}
        pending={confirm.isPending}
        error={authErrorMessage(confirm.error, "setup")}
        submitLabel={t("auth.setup.submit")}
        onSubmit={(code) => confirm.mutate(code)}
      />
    </AuthScreen>
  );
}

/** QR + setup key + 6-digit code form; shared by first setup and "Change authenticator". */
export function TwoFactorSetupPanel({
  setup,
  pending,
  error: serverError,
  submitLabel,
  onSubmit,
}: {
  setup: SetupData | undefined;
  pending: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: (code: string) => void;
}) {
  const toast = useToast();
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<OtpValues>({ resolver: zodResolver(otpSchema), defaultValues: { code: "" } });
  const error = errors.code?.message ?? serverError;

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(setup?.setupKey.replaceAll(" ", "") ?? "");
      toast({ title: t("auth.setup.copied"), tone: "success" });
    } catch {
      toast({ title: t("auth.setup.copyFailed"), tone: "danger" });
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => onSubmit(values.code))}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col items-center gap-5 min-[420px]:flex-row min-[420px]:items-start">
        {/* Both endpoints can create the setup secret; finish setup before loading the QR. */}
        {apiMode === "http" ? (
          setup ? (
            // eslint-disable-next-line @next/next/no-img-element -- static export: server-rendered private SVG
            <img
              src={twoFactorQrUrl}
              alt={t("auth.setup.qrAlt")}
              className="size-40 shrink-0 rounded-xl bg-white"
            />
          ) : (
            <div className="size-40 shrink-0 rounded-xl bg-white" aria-busy="true" />
          )
        ) : (
          <MockQr value={setup?.otpauthUri ?? ""} className="size-40 shrink-0 rounded-xl" />
        )}
        <ol className="flex flex-col gap-3.5 text-sm text-body">
          <li className="flex gap-3">
            <StepNumber>1</StepNumber>
            <span>
              {t("auth.setup.step1a")}
              <strong className="font-semibold text-white">{t("auth.setup.step1b")}</strong>
              {t("auth.setup.step1c")}
            </span>
          </li>
          <li className="flex gap-3">
            <StepNumber>2</StepNumber>
            <span>
              {t("auth.setup.step2a")}
              <strong className="font-semibold text-white">{t("auth.setup.step2b")}</strong>
              {t("auth.setup.step2c")}
            </span>
          </li>
          <li className="flex gap-3">
            <StepNumber>3</StepNumber>
            <span>{t("auth.setup.step3")}</span>
          </li>
        </ol>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-medium leading-[18px] text-white">{t("auth.setup.keyLabel")}</p>
        <div className="well flex h-[52px] items-center justify-between gap-3 pl-3.5 pr-2">
          <code className="truncate font-mono text-sm font-semibold tracking-wider text-white">
            {setup?.setupKey ?? " "}
          </code>
          <Button variant="secondary" size="sm" onClick={copyKey} disabled={!setup}>
            <Copy />
            {t("auth.setup.copy")}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-medium leading-[18px] text-white">{t("auth.setup.codeLabel")}</p>
        <Controller
          control={control}
          name="code"
          render={({ field }) => (
            <OtpInput
              value={field.value}
              onChange={field.onChange}
              invalid={Boolean(error)}
              className="justify-center"
            />
          )}
        />
        <FormError>{error}</FormError>
      </div>

      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {submitLabel}
      </Button>
    </form>
  );
}
