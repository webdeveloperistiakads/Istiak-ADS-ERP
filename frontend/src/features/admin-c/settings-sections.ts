import type { z } from "zod";
import type { AdminSettings } from "@/lib/api/admin-c-types";
import type { settingsSchema } from "./schemas";

export type SettingsValues = z.infer<typeof settingsSchema>;

/** Settings sections whose fields are edited in the shared form and saved by their own button. */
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
 * The PUT body for one section (or "all"): the server's saved values, with only that section's
 * edits on top, so saving one card never sends another card's unsaved edits. Fields the page
 * never edits (time zone, currency, day divisor, Stellar mask, sync interval) always come from
 * the server.
 */
export function sectionPayload(
  server: AdminSettings,
  values: SettingsValues,
  section: FormSection | "all",
): AdminSettings {
  const fields =
    section === "all" ? FORM_SECTIONS.flatMap((s) => SECTION_FIELDS[s]) : SECTION_FIELDS[section];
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
