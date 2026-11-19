import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { DesignSystemPage } from "./design-system-page";

export function generateStaticParams() {
  return process.env.NODE_ENV === "production"
    ? [{ section: "__dev-only__" }]
    : [{ section: "design-system" }];
}

export const dynamicParams = false;

export function generateMetadata(): Metadata {
  return {
    title: t("qa.designTitle"),
    description: t("qa.appDescription"),
  };
}

export default function Page({ params }: { params: { section: string } }) {
  if (process.env.NODE_ENV === "production" || params.section !== "design-system") notFound();
  return <DesignSystemPage />;
}
