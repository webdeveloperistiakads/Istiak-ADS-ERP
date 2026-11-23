import type { MessageKey } from "@/lib/i18n";

/** Every settings page, in menu order. Each id is a static route: /admin/settings/<id>/. */
export const SETTINGS_PAGES = [
  { id: "company", label: "adminC.company" },
  { id: "late-policy", label: "adminC.latePolicy" },
  { id: "stellar", label: "adminC.stellar" },
  { id: "two-factor", label: "adminC.twoFactor" },
  { id: "office-hours", label: "adminC.officeHours" },
  { id: "points-salary", label: "adminC.pointsSalary" },
  { id: "notifications", label: "adminC.notifications" },
] as const satisfies readonly { id: string; label: MessageKey }[];

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

export const SETTINGS_ROOT = "/admin/settings/";
export const DEFAULT_SETTINGS_PAGE: SettingsPageId = "company";

export const settingsHref = (id: SettingsPageId) => `${SETTINGS_ROOT}${id}/`;

export const isSettingsPage = (id: string): id is SettingsPageId =>
  SETTINGS_PAGES.some((page) => page.id === id);

export const settingsPageLabel = (id: SettingsPageId): MessageKey =>
  SETTINGS_PAGES.find((page) => page.id === id)!.label;

/** The page a pathname shows (`/admin/settings/stellar` or `/admin/settings/stellar/`), if any. */
export function settingsPageFromPath(pathname: string): SettingsPageId | null {
  if (!pathname.startsWith(SETTINGS_ROOT)) return null;
  const id = pathname.slice(SETTINGS_ROOT.length).split("/")[0] ?? "";
  return isSettingsPage(id) ? id : null;
}

/**
 * Where /admin/settings/ sends the admin. Old one-page links used a section hash
 * (/admin/settings/#stellar); those open the matching page, anything else opens Company info.
 */
export function settingsPathForHash(hash: string): string {
  const id = decodeURIComponent(hash.replace(/^#/, "")).trim().toLowerCase();
  return settingsHref(isSettingsPage(id) ? id : DEFAULT_SETTINGS_PAGE);
}
