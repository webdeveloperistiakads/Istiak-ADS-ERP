"use client";

import { useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Info, ShieldCheck, User } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Controller, useForm } from "react-hook-form";
import { BrandLogo } from "@/components/shell/brand-logo";
import { Field, PasswordInput } from "@/components/surface/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { authRoutes } from "@/lib/auth/guard";
import { demoLoginsVisible } from "@/lib/api/mode";
import { bootstrapCsrf } from "@/lib/api/http/fetcher";
import { t } from "@/lib/i18n";
import { AuthScreen, linkClass } from "./auth-screen";
import { authErrorMessage, useLogin } from "./hooks";
import { loginSchema, type LoginValues } from "./schemas";

const DemoLogins = dynamic(() => import("./demo-logins").then((m) => m.DemoLogins), { ssr: false });
const showDemo = demoLoginsVisible(
  process.env.NEXT_PUBLIC_API_MODE,
  process.env.NEXT_PUBLIC_SHOW_DEMO_LOGINS,
);

export function LoginForm() {
  const login = useLogin();
  useEffect(() => {
    bootstrapCsrf().catch(() => {});
  }, []);
  const {
    register,
    control,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: "", password: "", remember: false },
  });
  const serverError = authErrorMessage(login.error, "login");
  const passwordError = errors.password?.message ?? serverError;

  return (
    <AuthScreen
      mark={<BrandLogo size={80} className="rounded-[22px]" />}
      title={t("auth.login.title")}
      description={t("auth.login.subtitle")}
      footer={
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="size-4" />
          {t("auth.login.protected")}
        </span>
      }
    >
      <form
        noValidate
        onSubmit={handleSubmit((values) => login.mutate(values))}
        className="flex flex-col gap-5"
      >
        <Field label={t("auth.login.username")} htmlFor="username" error={errors.username?.message}>
          <Input
            id="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            placeholder={t("auth.login.usernamePlaceholder")}
            icon={<User />}
            aria-invalid={errors.username ? true : undefined}
            aria-describedby={errors.username ? "username-note" : undefined}
            className="h-12 sm:h-11"
            {...register("username")}
          />
        </Field>

        <Field label={t("auth.login.password")} htmlFor="password" error={passwordError}>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            aria-invalid={passwordError ? true : undefined}
            aria-describedby={passwordError ? "password-note" : undefined}
            className="h-12 sm:h-11"
            {...register("password")}
          />
        </Field>

        <p className="type-label flex gap-3 text-[13px] sm:rounded-button sm:border sm:border-sky/25 sm:bg-sky/10 sm:px-3.5 sm:py-3 sm:text-body">
          <Info className="mt-0.5 hidden size-4 shrink-0 text-sky-text sm:block" />
          {t("auth.login.hint")}
        </p>

        <Button type="submit" size="lg" disabled={login.isPending} className="w-full">
          {t("auth.login.submit")}
        </Button>

        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2.5 text-[13px] text-body">
            <Controller
              control={control}
              name="remember"
              render={({ field }) => (
                <Checkbox
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
              )}
            />
            {t("auth.login.remember")}
          </label>
          <Link href={authRoutes.forgot} className={`${linkClass} text-[13px]`}>
            <span className="sm:hidden">{t("auth.login.forgotShort")}</span>
            <span className="hidden sm:inline">{t("auth.login.forgot")}</span>
          </Link>
        </div>
      </form>

      {showDemo && (
        <DemoLogins
          onUse={(username, password) => {
            setValue("username", username, { shouldValidate: true });
            setValue("password", password, { shouldValidate: true });
          }}
        />
      )}
    </AuthScreen>
  );
}
