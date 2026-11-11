"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, ShieldCheck } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { OtpInput } from "@/components/surface/otp-input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { AuthScreen, FormError, IconTile, linkClass } from "./auth-screen";
import { authErrorMessage, isLockedError, useLogout, useSession, useVerifyCode } from "./hooks";
import { verifySchema, type VerifyValues } from "./schemas";

const notes = ["auth.verify.note1", "auth.verify.note2", "auth.verify.note3"] as const;

export function VerifyCodeForm() {
  const { data: user } = useSession();
  const verify = useVerifyCode();
  const logout = useLogout();
  const {
    control,
    register,
    handleSubmit,
    setValue,
    clearErrors,
    formState: { errors },
  } = useForm<VerifyValues>({
    resolver: zodResolver(verifySchema),
    defaultValues: { code: "", useBackup: false, trustDevice: false },
  });
  const useBackup = useWatch({ control, name: "useBackup" });
  const locked = isLockedError(verify.error);
  const error = errors.code?.message ?? authErrorMessage(verify.error, "verify");

  const submit = handleSubmit((values) =>
    verify.mutate(
      { code: values.code, trustDevice: values.trustDevice },
      // A wrong code clears the boxes so the next one can be typed straight away.
      { onError: () => setValue("code", "") },
    ),
  );

  function toggleBackup() {
    setValue("useBackup", !useBackup);
    setValue("code", "");
    clearErrors();
    verify.reset();
  }

  return (
    <AuthScreen
      mark={
        <IconTile>
          <ShieldCheck />
        </IconTile>
      }
      title={t("auth.verify.title")}
      description={
        useBackup ? (
          t("auth.verify.backupBody")
        ) : (
          <>
            {t("auth.verify.bodyA")}
            <strong className="font-semibold text-white">{t("app.fullName")}</strong>
            {t("auth.verify.bodyB")}
          </>
        )
      }
      onBack={() => logout.mutate()}
      footer={
        <>
          {t("auth.verify.signedInAs", { username: user?.username ?? "" })}
          <button type="button" onClick={() => logout.mutate()} className={linkClass}>
            {t("auth.verify.notYou")}
          </button>
        </>
      }
      notes={notes.map((key) => (
        <li key={key}>{t(key)}</li>
      ))}
    >
      <form noValidate onSubmit={submit} className="flex flex-col items-center gap-5">
        {useBackup ? (
          <Input
            aria-label={t("auth.verify.backupLabel")}
            placeholder={t("auth.verify.backupPlaceholder")}
            icon={<KeyRound />}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus
            disabled={locked}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "verify-error" : undefined}
            className="h-12 font-mono tracking-wider"
            {...register("code")}
          />
        ) : (
          <Controller
            control={control}
            name="code"
            render={({ field }) => (
              <OtpInput
                size="lg"
                value={field.value}
                onChange={field.onChange}
                invalid={Boolean(error)}
                disabled={locked}
                autoFocus
                describedBy={error ? "verify-error" : undefined}
              />
            )}
          />
        )}
        <FormError id="verify-error">{error}</FormError>

        <label className="flex items-center gap-2.5 text-sm text-body">
          <Controller
            control={control}
            name="trustDevice"
            render={({ field }) => (
              <Checkbox
                checked={field.value}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
            )}
          />
          {t("auth.verify.trust")}
        </label>

        <Button type="submit" size="lg" disabled={verify.isPending || locked} className="w-full">
          {t("auth.verify.submit")}
        </Button>

        <button type="button" onClick={toggleBackup} className={`${linkClass} text-sm font-semibold`}>
          {t(useBackup ? "auth.verify.useApp" : "auth.verify.useBackup")}
        </button>
      </form>
    </AuthScreen>
  );
}
