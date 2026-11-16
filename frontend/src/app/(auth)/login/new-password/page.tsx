import type { Metadata } from "next";
import { NewPasswordForm } from "@/features/auth/new-password-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.newPassword.title"),
  description: t("qa.pageDescription", { page: t("auth.newPassword.title") }),
};

export default function Page() {
  return <NewPasswordForm />;
}
