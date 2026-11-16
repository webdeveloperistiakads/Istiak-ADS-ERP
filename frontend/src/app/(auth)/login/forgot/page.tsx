import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.forgot.title"),
  description: t("qa.pageDescription", { page: t("auth.forgot.title") }),
};

export default function Page() {
  return <ForgotPasswordForm />;
}
