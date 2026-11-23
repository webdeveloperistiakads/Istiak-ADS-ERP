"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { settingsPathForHash } from "./pages";
import { useHashSettingsPage } from "./settings-shell";
import { SettingsSkeleton } from "./skeleton";

/** /admin/settings/ opens Company info; old /admin/settings/#stellar links open that page. */
export function SettingsRedirect() {
  const router = useRouter();
  const page = useHashSettingsPage();
  useEffect(() => {
    router.replace(settingsPathForHash(window.location.hash));
  }, [router]);
  return <SettingsSkeleton page={page} />;
}
