import type { Metadata } from "next";
import { LoginForm } from "@/features/auth/login-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.login.submit"),
  description: t("qa.pageDescription", { page: t("auth.login.submit") }),
};

export default function Page() {
  return <LoginForm />;
}
