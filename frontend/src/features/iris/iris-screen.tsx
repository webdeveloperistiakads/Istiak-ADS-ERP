"use client";

import { PageHeader } from "@/components/shell/app-shell";
import { IrisChat } from "@/components/iris/iris-chat";
import { t } from "@/lib/i18n";
import type { UserRole } from "@/types";

/** Full-page Iris workspace for the admin or employee panel. */
export function IrisScreen({ role }: { role: UserRole }) {
  return (
    <>
      <PageHeader
        breadcrumb={t(role === "admin" ? "iris.breadcrumbAdmin" : "iris.breadcrumbEmployee")}
        title={t("iris.title")}
        subtitle={t("iris.description")}
      />
      <IrisChat role={role} />
    </>
  );
}
