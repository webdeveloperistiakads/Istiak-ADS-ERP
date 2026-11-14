import type { Metadata } from "next";
import { VerifyCodeForm } from "@/features/auth/verify-code-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.verify.title"),
  description: t("qa.pageDescription", { page: t("auth.verify.title") }),
};

export default function Page() {
  return <VerifyCodeForm />;
}
