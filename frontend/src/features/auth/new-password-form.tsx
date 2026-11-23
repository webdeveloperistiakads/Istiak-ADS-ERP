"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { Field, PasswordInput } from "@/components/surface/field";
import { Button } from "@/components/ui/button";
import { checkPassword, passwordRules, passwordStrength } from "@/lib/auth/password-rules";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AuthScreen, FormError } from "./auth-screen";
import { authErrorMessage, useChangePassword, useTwoFactorEnabled } from "./hooks";
import { newPasswordSchema, type NewPasswordValues } from "./schemas";

const ruleLabels = {
  length: "auth.newPassword.ruleLength",
  uppercase: "auth.newPassword.ruleUppercase",
  number: "auth.newPassword.ruleNumber",
  symbol: "auth.newPassword.ruleSymbol",
} as const;

const strengthLabels = [
  "auth.newPassword.strength0",
  "auth.newPassword.strength1",
  "auth.newPassword.strength2",
  "auth.newPassword.strength3",
  "auth.newPassword.strength4",
] as const;

// Strength colors: red up to 2 rules, amber at 3, green when all 4 are met.
const strengthTone = (score: number) =>
  score >= 4
    ? { bar: "bg-success", text: "text-success-text" }
    : score === 3
      ? { bar: "bg-warning", text: "text-warning-text" }
      : { bar: "bg-danger", text: "text-danger-text" };

export function NewPasswordForm() {
  const changePassword = useChangePassword();
  const twoFactorOn = useTwoFactorEnabled(); // off: no step bar, the password is the only step
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<NewPasswordValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });
  const [password, confirm] = useWatch({ control, name: ["password", "confirm"] });
  const rules = checkPassword(password);
  const score = passwordStrength(password);
  const tone = strengthTone(score);
  const matches = confirm.length > 0 && confirm === password;

  return (
    <AuthScreen
      step={twoFactorOn ? 1 : undefined}
      showStepLabel
      title={t("auth.newPassword.title")}
      description={t("auth.newPassword.subtitle")}
    >
      <form
        noValidate
        onSubmit={handleSubmit((values) => changePassword.mutate(values.password))}
        className="flex flex-col gap-5"
      >
        <div className="flex flex-col gap-3">
          <Field
            label={t("auth.newPassword.password")}
            htmlFor="new-password"
            error={errors.password?.message}
          >
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              autoFocus
              aria-invalid={errors.password ? true : undefined}
              aria-describedby="password-rules"
              className={cn("h-12 sm:h-11", score === 4 && "border-success/60")}
              {...register("password")}
            />
          </Field>

          <div aria-hidden className="flex gap-1.5">
            {[1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                className={cn("h-1.5 flex-1 rounded-full", bar <= score ? tone.bar : "bg-white/10")}
              />
            ))}
          </div>
          <p className="type-label flex justify-between text-xs" aria-live="polite">
            {t("auth.newPassword.strength")}
            {password && <span className={cn("font-semibold", tone.text)}>{t(strengthLabels[score])}</span>}
          </p>

          <ul id="password-rules" className="grid grid-cols-2 gap-x-4 gap-y-2">
            {passwordRules.map(({ id }) => (
              <li
                key={id}
                className={cn("flex items-center gap-2 text-[13px]", rules[id] ? "text-body" : "text-muted")}
              >
                <span
                  className={cn(
                    "flex size-[18px] shrink-0 items-center justify-center rounded-full border",
                    rules[id]
                      ? "border-success/60 bg-success/20 text-success-text"
                      : "border-white/20 text-transparent",
                  )}
                >
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {t(ruleLabels[id])}
                <span className="sr-only">
                  {t(rules[id] ? "auth.newPassword.ruleMet" : "auth.newPassword.ruleNotMet")}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <Field
          label={t("auth.newPassword.confirm")}
          htmlFor="confirm-password"
          error={errors.confirm?.message}
          hint={matches && <span className="text-success-text">{t("auth.newPassword.match")}</span>}
        >
          <PasswordInput
            id="confirm-password"
            autoComplete="new-password"
            aria-invalid={errors.confirm ? true : undefined}
            aria-describedby="confirm-password-note"
            className="h-12 sm:h-11"
            {...register("confirm")}
          />
        </Field>

        <p className="type-label text-xs">{t("qa.credentialNote")}</p>
        <FormError>{authErrorMessage(changePassword.error, "setup")}</FormError>

        <Button type="submit" size="lg" disabled={changePassword.isPending} className="w-full">
          {t("auth.newPassword.submit")}
        </Button>
      </form>
    </AuthScreen>
  );
}
