import type { z } from "zod";
import type { AdminSettings } from "@/lib/api/admin-c-types";
import type { settingsSchema } from "./schemas";

export type SettingsValues = z.infer<typeof settingsSchema>;

/** Settings pages whose fields are edited in a form and saved by the page's own button. */
export const SECTION_FIELDS = {
  company: ["name", "phone", "address"],
  "late-policy": ["graceMinutes", "latesPerDeduction", "lateKpiEnabled"],
  "office-hours": ["officeStart", "officeEnd"],
  "points-salary": ["pointValue"],
  notifications: ["notifications"],
} as const satisfies Record<string, readonly (keyof SettingsValues)[]>;

export type FormSection = keyof typeof SECTION_FIELDS;
export type SectionField = (typeof SECTION_FIELDS)[FormSection][number];

export const FORM_SECTIONS = Object.keys(SECTION_FIELDS) as FormSection[];

export const isFormSection = (id: string): id is FormSection => id in SECTION_FIELDS;

/**
 * The PUT body for one settings page: the server's saved values, with only that page's
 * edits on top, so saving one page never sends another page's values. Fields the page
 * never edits (time zone, currency, day divisor, Stellar mask, sync interval) always come from
 * the server.
 */
export function sectionPayload(
  server: AdminSettings,
  values: SettingsValues,
  section: FormSection,
): AdminSettings {
  const fields = SECTION_FIELDS[section];
  const next: AdminSettings = structuredClone(server);
  for (const field of fields) {
    (next as unknown as Record<string, unknown>)[field] = structuredClone(values[field]);
  }
  return next;
}

/** Sections with at least one changed field, from react-hook-form's `dirtyFields`. */
export function dirtySections(dirtyFields: Partial<Record<string, unknown>>): FormSection[] {
  const changed = (value: unknown): boolean =>
    value === true ||
    (typeof value === "object" && value !== null && Object.values(value).some((inner) => changed(inner)));
  return FORM_SECTIONS.filter((section) =>
    SECTION_FIELDS[section].some((field) => changed(dirtyFields[field])),
  );
}
