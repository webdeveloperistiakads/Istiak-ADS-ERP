import content from "@/content/manual/manual.json";
import type { UserRole } from "@/types";

export type ManualStep = string | { text: string; role: string };

export interface ManualTopic {
  /** Used in deep links: /admin/manual/#id */
  id: string;
  title: string;
  /** Who can use the feature. Admins read every topic. */
  audience: string[];
  pages: string[];
  what: string;
  items?: string[];
  steps: ManualStep[];
  notes: string[];
  related: string[];
}

export interface ManualGroup {
  id: string;
  title: string;
  topics: ManualTopic[];
}

export const manualContent: ManualGroup[] = content.groups;

export const stepText = (step: ManualStep) => (typeof step === "string" ? step : step.text);

/** What this panel may read: employees lose admin-only topics, steps and page paths. */
export function manualFor(role: UserRole, groups: ManualGroup[] = manualContent): ManualGroup[] {
  if (role === "admin") return groups;
  const visible = groups
    .map((group) => ({
      ...group,
      topics: group.topics.filter((topic) => topic.audience.includes(role)),
    }))
    .filter((group) => group.topics.length > 0);
  const ids = new Set(visible.flatMap((group) => group.topics.map((topic) => topic.id)));
  return visible.map((group) => ({
    ...group,
    topics: group.topics.map((topic) => ({
      ...topic,
      pages: topic.pages.filter((page) => !page.startsWith("/admin/")),
      steps: topic.steps.filter((step) => typeof step === "string" || step.role === role),
      related: topic.related.filter((id) => ids.has(id)),
    })),
  }));
}

export interface InlinePart {
  type: "text" | "bold" | "italic" | "code";
  value: string;
  children?: InlinePart[];
}

const INLINE = /(`[^`]+`|\*\*(?:(?!\*\*).)+\*\*|\*[^*]+\*)/;

/** The small markdown subset the content uses: **bold**, *italic* and `code`. */
export function parseInline(text: string): InlinePart[] {
  return text
    .split(INLINE)
    .map((value, index): InlinePart | null => {
      if (!value) return null;
      // split() with one capture group puts the matches at the odd positions.
      if (index % 2 === 0) return { type: "text", value };
      if (value.startsWith("`")) return { type: "code", value: value.slice(1, -1) };
      const bold = value.startsWith("**");
      const inner = value.slice(bold ? 2 : 1, bold ? -2 : -1);
      return { type: bold ? "bold" : "italic", value: inner, children: parseInline(inner) };
    })
    .filter((part) => part !== null);
}

export function plainText(text: string): string {
  const join = (parts: InlinePart[]): string =>
    parts.map((part) => (part.children ? join(part.children) : part.value)).join("");
  return join(parseInline(text));
}

/** Topics whose title, section name or text contains the query (case-insensitive). */
export function searchManual(groups: ManualGroup[], query: string): ManualGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return groups;
  return groups
    .map((group) => ({
      ...group,
      topics: group.topics.filter((topic) =>
        [
          group.title,
          topic.title,
          topic.what,
          ...(topic.items ?? []),
          ...topic.steps.map(stepText),
          ...topic.notes,
          ...topic.pages,
        ].some((text) => plainText(text).toLowerCase().includes(needle)),
      ),
    }))
    .filter((group) => group.topics.length > 0);
}
