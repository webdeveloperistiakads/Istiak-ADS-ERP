"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, KeyRound, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authRoutes } from "@/lib/auth/guard";
import { t } from "@/lib/i18n";
import { AuthScreen, FormError, IconTile, linkClass } from "./auth-screen";
import { authErrorMessage, useRequestPasswordReset } from "./hooks";
import { forgotSchema, type ForgotValues } from "./schemas";

// No design exists for this screen: built only from the login screen's parts.
export function ForgotPasswordForm() {
  const router = useRouter();
  const request = useRequestPasswordReset();
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema), defaultValues: { username: "" } });

  const backLink = (
    <Link href={authRoutes.login} className={linkClass}>
      {t("auth.forgot.backToLogin")}
    </Link>
  );

  return (
    <AuthScreen
      mark={
        <IconTile>
          <KeyRound />
        </IconTile>
      }
      title={t("auth.forgot.title")}
      description={t("auth.forgot.subtitle")}
      onBack={() => router.push(authRoutes.login)}
      footer={backLink}
    >
      {request.isSuccess ? (
        <EmptyState
          icon={<CircleCheck />}
          title={t("auth.forgot.sentTitle")}
          description={t("auth.forgot.sentBody", { username: getValues("username").trim() })}
          className="px-0 py-2"
        />
      ) : (
        <form
          noValidate
          onSubmit={handleSubmit((values) => request.mutate(values.username))}
          className="flex flex-col gap-5"
        >
          <Field
            label={t("auth.login.username")}
            htmlFor="forgot-username"
            error={errors.username?.message}
            hint={t("auth.forgot.note")}
          >
            <Input
              id="forgot-username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              placeholder={t("auth.login.usernamePlaceholder")}
              icon={<User />}
              aria-invalid={errors.username ? true : undefined}
              aria-describedby="forgot-username-note"
              className="h-12 sm:h-11"
              {...register("username")}
            />
          </Field>
          <FormError>{authErrorMessage(request.error, "login")}</FormError>
          <Button type="submit" size="lg" disabled={request.isPending} className="w-full">
            {t("auth.forgot.submit")}
          </Button>
        </form>
      )}
    </AuthScreen>
  );
}
