import type { Complaint, LegacyComplaintStatus } from "@/lib/api/admin-c-types";
import type { ComplaintInput } from "@/lib/api/me-types";
import type { MentionAccount, PublicComplaint, PublicComplaintMessage } from "@/lib/api/phase8-types";
import type { ComplaintResolution, ComplaintValidity } from "@/types";

export const resolutions: ComplaintResolution[] = ["review", "resolved", "unsolved"];
export const validities: ComplaintValidity[] = ["unassessed", "valid", "invalid"];

/** Old stored complaints had one status; the new model has progress and validity. */
export function migrateComplaint(complaint: Complaint & { status?: LegacyComplaintStatus }): Complaint {
  const { status, ...rest } = complaint;
  return {
    ...rest,
    resolution: complaint.resolution ?? (status === "resolved" ? "resolved" : "review"),
    validity: complaint.validity ?? "unassessed",
  };
}

export function complaintCounts(complaints: Pick<Complaint, "resolution">[]) {
  const count = (resolution: ComplaintResolution) =>
    complaints.filter((item) => item.resolution === resolution).length;
  return { review: count("review"), resolved: count("resolved"), unsolved: count("unsolved") };
}

/** Sidebar and dashboard badge: everything still waiting, whatever its validity. */
export function unresolvedCount(complaints: Pick<Complaint, "resolution">[]): number {
  const counts = complaintCounts(complaints);
  return counts.review + counts.unsolved;
}

export interface ComplaintLabels {
  anonymous: string;
  you: string;
  youHidden: string;
}

/**
 * A complaint as any employee may see it. Every employee sees every
 * complaint, but: internal notes (and any hint that they exist) are removed,
 * and when the author hid their name everyone else sees "Anonymous" on the
 * complaint and on the author's own messages. Only the admin sees the name.
 */
export function publicComplaint(
  complaint: Complaint,
  viewerId: string,
  accounts: MentionAccount[],
  labels: ComplaintLabels,
): PublicComplaint {
  const author = accounts.find((account) => account.id === complaint.employeeId);
  const mine = Boolean(complaint.employeeId) && complaint.employeeId === viewerId;
  // A complaint with no known author is anonymous to everyone.
  const hidden = Boolean(complaint.hideName) || !author;

  const authorLabel = mine
    ? hidden
      ? labels.youHidden
      : labels.you
    : hidden
      ? labels.anonymous
      : author!.displayName;

  const publicMessages = complaint.messages.filter((message) => !message.internal);
  const messages: PublicComplaintMessage[] = publicMessages.map((message) => {
    const fromAuthor = Boolean(author) && message.author === author!.displayName;
    return {
      id: message.id,
      authorLabel: fromAuthor ? authorLabel : message.author,
      body: message.body,
      time: message.time,
      fromAuthor,
    };
  });

  return {
    id: complaint.id,
    title: complaint.title,
    category: complaint.category,
    body: publicMessages[0]?.body ?? "",
    raisedAt: complaint.raisedAt,
    resolution: complaint.resolution,
    validity: complaint.validity,
    mine,
    authorLabel,
    tagged: complaint.taggedIds.flatMap((id) => {
      const account = accounts.find((item) => item.id === id);
      return account ? [{ id: account.id, username: account.username }] : [];
    }),
    messages,
  };
}

export type ComplaintFilter = "all" | "mine" | "tagged";

export function filterComplaints(
  complaints: PublicComplaint[],
  viewerId: string,
  filter: ComplaintFilter,
  search = "",
): PublicComplaint[] {
  const text = search.trim().toLowerCase();
  return complaints.filter((complaint) => {
    if (filter === "mine" && !complaint.mine) return false;
    if (filter === "tagged" && !complaint.tagged.some((account) => account.id === viewerId)) return false;
    if (!text) return true;
    return `${complaint.title} ${complaint.category} ${complaint.body}`.toLowerCase().includes(text);
  });
}

/**
 * The "@…" being typed just before the caret, or null.
 * "Please ask @nab" with the caret at the end → { query: "nab", start: 11 }.
 */
export function mentionQuery(text: string, caret: number): { query: string; start: number } | null {
  const match = /(^|\s)@([a-z0-9._]*)$/i.exec(text.slice(0, caret));
  if (!match) return null;
  return { query: match[2].toLowerCase(), start: caret - match[2].length - 1 };
}

/** Accounts whose username or name starts with the query, minus those already tagged. */
export function searchAccounts(
  accounts: MentionAccount[],
  query: string,
  excludeIds: string[],
  limit = 6,
): MentionAccount[] {
  const text = query.toLowerCase();
  return accounts
    .filter((account) => !excludeIds.includes(account.id))
    .filter(
      (account) =>
        account.username.toLowerCase().startsWith(text) ||
        account.displayName
          .toLowerCase()
          .split(/\s+/)
          .some((word) => word.startsWith(text)),
    )
    .slice(0, limit);
}

/** Replaces the "@query" before the caret with "@username " and returns the new caret. */
export function insertMention(
  text: string,
  caret: number,
  username: string,
): { text: string; caret: number } {
  const found = mentionQuery(text, caret);
  if (!found) return { text, caret };
  const inserted = `@${username} `;
  return {
    text: text.slice(0, found.start) + inserted + text.slice(caret),
    caret: found.start + inserted.length,
  };
}

/** Trims the text and keeps only real accounts as tags, each once, never the author. */
export function cleanComplaint(input: ComplaintInput, authorId: string, knownIds: string[]): ComplaintInput {
  const taggedIds = [...new Set(input.taggedIds)].filter((id) => id !== authorId && knownIds.includes(id));
  return {
    subject: input.subject.trim(),
    category: input.category,
    body: input.body.trim(),
    taggedIds,
    hideName: input.hideName,
  };
}

/** Who to notify about a new complaint: active tagged accounts, never the author. */
export function mentionRecipients(
  taggedIds: string[],
  authorId: string,
  accounts: MentionAccount[],
): MentionAccount[] {
  return accounts.filter(
    (account) => account.active && account.id !== authorId && taggedIds.includes(account.id),
  );
}
