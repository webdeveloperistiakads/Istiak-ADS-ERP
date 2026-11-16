import type { Metadata } from "next";
import { BackupCodes } from "@/features/auth/backup-codes";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.backup.title"),
  description: t("qa.pageDescription", { page: t("auth.backup.title") }),
};

export default function Page() {
  return <BackupCodes />;
}
