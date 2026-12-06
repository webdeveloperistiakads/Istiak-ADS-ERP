"use client";

import * as React from "react";
import { prefetchSpeech, speak as speakAloud, stopSpeech, type SpeechState } from "@/lib/iris/speech";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { IRIS_MAX_MESSAGE_CHARS } from "@/lib/iris/chat-logic";
import { nearChatBottom, sendsOnEnter } from "@/lib/iris/history";
import type { IrisAttachment, IrisCapabilities, IrisMessage, IrisTaskDraftBatchPayload } from "@/lib/iris/types";
import type { UserRole } from "@/types";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { SpeechToText } from "@/features/speech-to-text";
import { DraftCards } from "./draft-cards";
import { Icon, Orb, type IconName } from "./ic-icons";
import "./istiak-chat.css";

export interface PendingAttachment {
  localId: string;
  name: string;
  kind: "image" | "video";
  previewUrl: string;
  durationSeconds?: number | null;
  progress: number;
  status: "uploading" | "ready" | "error";
  error?: string;
  uploaded?: IrisAttachment;
  file?: File;
}

const THINKING_STEPS = {
  en: ["Thinking…", "Reading your workspace…", "Putting it together…"],
  bn: ["ভাবছি…", "তথ্য দেখছি…", "উত্তর সাজাচ্ছি…"],
} as const;
const ALMOST_THERE = { en: "Almost there…", bn: "প্রায় হয়ে গেছে…" } as const;
const STEP_MS = 2500;
const ALMOST_AFTER_MS = 20_000;
/** The sentences the server sends when no model could answer: they get a Retry button. */
const FAILED_ANSWER =
  /offline right now|unavailable right now|temporarily unavailable|taking longer than usual|too many requests right now|অফলাইনে আছে|সাময়িকভাবে পাওয়া যাচ্ছে না|বেশি সময় নিচ্ছে|অনেক বেশি অনুরোধ/i;

const ACTION_LABELS = {
  en: { copy: "Copy", copied: "Copied", read: "Read aloud", again: "Regenerate", good: "Good answer", bad: "Bad answer" },
  bn: { copy: "কপি", copied: "কপি হয়েছে", read: "জোরে পড়ুন", again: "আবার তৈরি করুন", good: "ভালো উত্তর", bad: "খারাপ উত্তর" },
} as const;

/** Bangla when the user's last message has Bengali letters, English otherwise. */
export function replyLanguage(userText: string): "bn" | "en" {
  return /[ঀ-৿]/.test(userText) ? "bn" : "en";
}

function clockTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** "Today", "Yesterday" or "Nov 21" for the divider between days. */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = Math.round((start.getTime() - day.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/**
 * The "working on it" state: the orb beside it spins faster, the dots pulse and a shimmering
 * status line rotates every few seconds. A real step from the server ("Checking attendance…")
 * replaces the rotation.
 */
function ThinkingIndicator({ status, lang }: { status?: string; lang: "bn" | "en" }) {
  const [elapsed, setElapsed] = React.useState(0);
  // Reduced motion: the status text stays on its first line instead of rotating.
  const [still] = React.useState(
    () => typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false),
  );
  React.useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - start), still ? 1000 : 500);
    return () => clearInterval(timer);
  }, [still]);

  const steps = THINKING_STEPS[lang];
  const step = still ? 0 : Math.floor(elapsed / STEP_MS) % steps.length;
  // "Thinking…" is only the server's generic first line; real steps ("Checking attendance…") win.
  const label = status && status !== "Thinking…" ? status : steps[step];
  const almost = elapsed >= ALMOST_AFTER_MS;

  return (
    <span role="status" aria-live="polite" className="flex min-w-[9rem] flex-col gap-1 py-1.5" lang={lang}>
      <span className="flex items-center gap-3">
        <span className="ic-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span key={label} className="ic-shimmer ic-reveal text-sm font-medium">
          {label}
        </span>
      </span>
      {almost && <span className="ic-reveal text-xs text-[#8ba0c2]">{ALMOST_THERE[lang]}</span>}
    </span>
  );
}

function formatDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return "";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

interface Suggestion {
  group: string;
  icon: IconName;
  title: string;
  hint: string;
  text: string;
}
const SUGGESTIONS: Record<UserRole, Suggestion[]> = {
  admin: [
    { group: "Tasks", icon: "task", title: "Create a task", hint: "Fix the login bug today, 4 hours", text: "Create a task: Fix the login bug today, 4 hours" },
    { group: "Tasks", icon: "task", title: "Assign a task", hint: "Redesign banners, 2 days", text: "Assign a task: Redesign banners, 2 days" },
    { group: "Attendance", icon: "clock", title: "Today's attendance", hint: "Who is in, late or on leave", text: "Summarize today's attendance" },
    { group: "Tasks", icon: "task", title: "Tasks needing attention", hint: "Overdue and waiting to start", text: "Which tasks need attention?" },
    { group: "Meetings", icon: "calendar", title: "Schedule a meeting", hint: "Tomorrow at 3 PM", text: "Schedule a meeting tomorrow at 3 PM" },
    { group: "Payroll", icon: "wallet", title: "This month's payroll", hint: "Explain how it adds up", text: "Explain this month's payroll" },
  ],
  employee: [
    { group: "Tasks", icon: "task", title: "Create a task", hint: "Redesign landing page banner, 3 hours", text: "Create a task: Redesign landing page banner, 3 hours" },
    { group: "Tasks", icon: "task", title: "Add a task with a deadline", hint: "Monthly client report by tomorrow", text: "Task: Write monthly client report by tomorrow" },
    { group: "Tasks", icon: "task", title: "My open tasks", hint: "What is still waiting", text: "What are my open tasks?" },
    { group: "Attendance", icon: "clock", title: "My attendance", hint: "This month at a glance", text: "Summarize my attendance" },
    { group: "Attendance", icon: "calendar", title: "Leave balance", hint: "How many days I have", text: "How many leave days do I have?" },
  ],
};
const MARKDOWN_PLUGINS = [remarkGfm];

export function parseTaskDrafts(content: string): IrisTaskDraftBatchPayload | null {
  if (!content || !content.startsWith("{") || !content.includes('"task_drafts"')) return null;
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    if (data && data.type === "task_drafts" && Array.isArray(data.drafts)) {
      const drafts = data.drafts.map((item, idx) => {
        const d = (item ?? {}) as Record<string, unknown>;
        return {
          index: typeof d.index === "number" ? d.index : idx,
          originalText: (d.originalText ?? d.original_text) as string | undefined,
          improvedTitle: String(d.improvedTitle ?? d.improved_title ?? d.originalText ?? d.original_text ?? ""),
          improvedDescription: String(d.improvedDescription ?? d.improved_description ?? ""),
          estimatedMinutes: Number(d.estimatedMinutes ?? d.estimated_minutes ?? 60),
          estimateReason: (d.estimateReason ?? d.estimate_reason) as string | undefined,
          priority: (d.priority as "low" | "medium" | "high") ?? "medium",
          priorityReason: (d.priorityReason ?? d.priority_reason) as string | undefined,
          dueAt: (d.dueAt ?? d.due_at ?? null) as string | null,
          dueLabel: (d.dueLabel ?? d.due_label) as string | undefined,
          deadlineSource: (d.deadlineSource ?? d.deadline_source) as
            | "stated"
            | "suggested"
            | "none"
            | undefined,
          deadlineText: (d.deadlineText ?? d.deadline_text) as string | undefined,
          deadlineNote: (d.deadlineNote ?? d.deadline_note) as string | undefined,
          assignees: Array.isArray(d.assignees) ? d.assignees : [],
          unresolvedMentions: Array.isArray(d.unresolvedMentions ?? d.unresolved_mentions)
            ? ((d.unresolvedMentions ?? d.unresolved_mentions) as IrisTaskDraftBatchPayload["drafts"][number]["unresolvedMentions"])
            : [],
          status: (d.status as "open" | "confirmed" | "discarded") ?? "open",
          createdTaskId: (d.createdTaskId ?? d.created_task_id) as string | undefined,
        };
      });
      const refusedRaw = Array.isArray(data.refused) ? data.refused : [];
      const refused = refusedRaw.map((item) => {
        const r = (item ?? {}) as Record<string, unknown>;
        return {
          text: String(r.text ?? r.original_text ?? r.originalText ?? ""),
          reason: String(r.reason ?? ""),
        };
      });
      return {
        type: "task_drafts",
        message: String(data.message ?? ""),
        draftBatchId: String(data.draftBatchId ?? data.draft_batch_id ?? ""),
        drafts,
        refused,
      };
    }
  } catch {
    return null;
  }
  return null;
}


type PillKind = "ok" | "warn" | "neutral" | "sky" | "err";
const STATUS_WORDS: [RegExp, PillKind, IconName][] = [
  [/^(present|on time|on-time|উপস্থিত|সময়মতো)$/i, "ok", "check"],
  [/^(approved|done|completed|paid|confirmed|অনুমোদিত|সম্পন্ন)$/i, "ok", "check"],
  [/^(late|লেট|দেরি)$/i, "warn", "clock"],
  [/^(overdue|মেয়াদোত্তীর্ণ)$/i, "warn", "clock"],
  [/^(on leave|leave|ছুটি|ছুটিতে)$/i, "neutral", "calendar"],
  [/^(weekly off|off|সাপ্তাহিক ছুটি)$/i, "neutral", "calendar"],
  [/^(inactive|not started|শুরু হয়নি)$/i, "neutral", "pause"],
  [/^(pending|waiting|অপেক্ষমান)$/i, "sky", "clock"],
  [/^(in progress|active|running|চলছে)$/i, "sky", "timer"],
  [/^(absent|rejected|declined|failed|অনুপস্থিত|প্রত্যাখ্যাত)$/i, "err", "close"],
];

/** The plain text of a table cell's children. */
function cellText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(cellText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return cellText(node.props.children);
  return "";
}

/** Status words in a table cell become pills, in English and Bangla. */
function StatusCell({ children }: { children?: React.ReactNode }) {
  const text = cellText(children).trim();
  const hit = STATUS_WORDS.find(([pattern]) => pattern.test(text));
  if (!hit) return <td>{children}</td>;
  return (
    <td>
      <span className={cn("ic-pill", `ic-pill-${hit[1]}`)}>
        <Icon name={hit[2]} size={12} stroke={2} />
        {text}
      </span>
    </td>
  );
}

export function MessageBubble({
  message,
  role = "employee",
  analyzingMedia = false,
  userText = "",
  onRetry,
  onRegenerate,
}: {
  message: IrisMessage;
  role?: UserRole;
  analyzingMedia?: boolean;
  /** The question this answer belongs to; picks the language of the thinking text. */
  userText?: string;
  onRetry?: () => void;
  /** Asks the previous question again; offered on the latest answer. */
  onRegenerate?: () => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
  const [vote, setVote] = React.useState<"up" | "down" | null>(null);
  const [lightbox, setLightbox] = React.useState<IrisAttachment | null>(null);
  const user = message.role === "user";
  const draftBatch = !user && message.content ? parseTaskDrafts(message.content) : null;
  const lang = replyLanguage(message.content || userText);
  const labels = ACTION_LABELS[lang];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  };
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const [voiceNote, setVoiceNote] = React.useState<string | null>(null);
  const [voiceState, setVoiceState] = React.useState<SpeechState>("idle");
  const speak = async () => {
    setVoiceNote(null);
    // A second click while it is loading or talking stops it.
    if (voiceState !== "idle") {
      stopSpeech();
      setVoiceState("idle");
      return;
    }
    const result = await speakAloud(message.content, setVoiceState);
    if (result === "no-bangla-voice")
      setVoiceNote(
        "The Bangla voice is unavailable right now. Please try again in a moment.",
      );
    else if (result === "unsupported") setVoiceNote("This browser can't read aloud.");
  };
  const isOfflineOrError =
    !user &&
    !message.streaming &&
    Boolean(onRetry) &&
    (String(message.id).startsWith("failed-") || FAILED_ANSWER.test(message.content));
  const time = clockTime(message.createdAt);
  const thinking = Boolean(message.streaming && !message.content);

  if (user) {
    return (
      <article className="ic-reveal flex w-full flex-col items-end gap-1" aria-label="Your message">
        {message.attachments && message.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2">
            {message.attachments.map((att) =>
              att.kind === "image" ? (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => setLightbox(att)}
                  aria-label={`View ${att.name}`}
                  className={cn(
                    "overflow-hidden rounded-xl border border-white/15 bg-black/20 transition-opacity hover:opacity-90",
                    analyzingMedia && "iris-media-shimmer",
                  )}
                >
                  <img src={att.url} alt={att.name} className="h-24 w-24 object-cover" />
                </button>
              ) : (
                <div
                  key={att.id}
                  className={cn(
                    "w-full max-w-xs overflow-hidden rounded-xl border border-white/15 bg-black/30",
                    analyzingMedia && "iris-media-shimmer",
                  )}
                >
                  <video controls preload="metadata" src={att.url} className="max-h-48 w-full" />
                </div>
              ),
            )}
          </div>
        )}
        {message.content ? (
          <div className="ic-msg-user" lang={lang === "bn" ? "bn" : undefined}>
            <p className="whitespace-pre-wrap">{message.content}</p>
          </div>
        ) : null}
        {time && (
          <time dateTime={message.createdAt} className="text-xs text-[#8ba0c2]">
            {time}
          </time>
        )}
        <Dialog open={Boolean(lightbox)} onOpenChange={(open) => !open && setLightbox(null)}>
          <DialogContent title={lightbox?.name ?? "Image preview"} description="Attached image">
            {lightbox && (
              <img src={lightbox.url} alt={lightbox.name} className="max-h-[75vh] w-full rounded-lg object-contain" />
            )}
          </DialogContent>
        </Dialog>
      </article>
    );
  }

  return (
    <article className="ic-reveal ic-ai-row" aria-label="Istiak AI answer">
      <Orb size={32} thinking={thinking} className="mt-0.5" />
      <div className="ic-ai-body" lang={lang === "bn" ? "bn" : undefined}>
        {thinking ? (
          <ThinkingIndicator status={message.status} lang={replyLanguage(userText)} />
        ) : draftBatch ? (
          <DraftCards payload={draftBatch} role={role} />
        ) : (
          <div className="flex flex-col gap-3">
            <ReactMarkdown
              remarkPlugins={MARKDOWN_PLUGINS}
              skipHtml
              components={{
                table: ({ children }) => (
                  <div className="max-w-full overflow-x-auto rounded-xl">
                    <table className="ic-tbl">{children}</table>
                  </div>
                ),
                td: ({ children }) => <StatusCell>{children}</StatusCell>,
                a: ({ href, children }) => {
                  const isInternal = href && (href.startsWith("/") || href.startsWith("#"));
                  if (isInternal) return <Link href={href}>{children}</Link>;
                  return (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  );
                },
              }}
            >
              {message.content}
            </ReactMarkdown>
            {message.streaming && <span className="ic-caret" aria-hidden="true" />}
          </div>
        )}
        {!thinking && (
          <div className="ic-meta ic-meta-actions">
            {isOfflineOrError && onRetry && (
              <button type="button" onClick={onRetry} className="ic-btn ic-btn-secondary mr-2 h-8 px-3 text-xs">
                <Icon name="regenerate" size={14} />
                Retry
              </button>
            )}
            {message.content && !message.streaming && !draftBatch && (
              <>
                <button
                  type="button"
                  onClick={() => void copy()}
                  aria-label={copied ? labels.copied : labels.copy}
                  title={copied ? labels.copied : labels.copy}
                  className="ic-ibtn ic-ibtn-sm"
                >
                  <Icon name={copied ? "check" : "copy"} size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => void speak()}
                  onMouseEnter={() => prefetchSpeech(message.content)}
                  onFocus={() => prefetchSpeech(message.content)}
                  aria-label={voiceState === "idle" ? labels.read : "Stop"}
                  aria-busy={voiceState === "loading"}
                  title={voiceState === "idle" ? labels.read : "Stop"}
                  className={cn("ic-ibtn ic-ibtn-sm", voiceState === "playing" && "text-sky-300")}
                >
                  {voiceState === "loading" ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : (
                    <Icon name="speaker" size={16} />
                  )}
                </button>
                {onRegenerate && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    aria-label={labels.again}
                    title={labels.again}
                    className="ic-ibtn ic-ibtn-sm"
                  >
                    <Icon name="regenerate" size={16} />
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={vote === "up"}
                  onClick={() => setVote(vote === "up" ? null : "up")}
                  aria-label={labels.good}
                  title={labels.good}
                  className="ic-ibtn ic-ibtn-sm"
                >
                  <Icon name="thumbUp" size={16} />
                </button>
                <button
                  type="button"
                  aria-pressed={vote === "down"}
                  onClick={() => setVote(vote === "down" ? null : "down")}
                  aria-label={labels.bad}
                  title={labels.bad}
                  className="ic-ibtn ic-ibtn-sm"
                >
                  <Icon name="thumbDown" size={16} />
                </button>
              </>
            )}
            {time && !message.streaming && (
              <time dateTime={message.createdAt} className="ml-2">
                {time}
              </time>
            )}
            {voiceNote && <span role="status" className="basis-full pt-1 text-xs text-amber-300">{voiceNote}</span>}
            {copyError && <span role="alert">Could not copy. Please select the text and copy it.</span>}
          </div>
        )}
      </div>
    </article>
  );
}

/** Today's numbers for the admin's empty state. Only what the server really returns is shown. */
function useAdminStats(enabled: boolean) {
  const [stats, setStats] = React.useState<{ label: string; value: string; ask: string }[]>([]);
  React.useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void api.dashboard
      .get()
      .then((data) => {
        if (!alive) return;
        const now = new Date();
        const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const today = data.attendance?.find((day) => day.date === key && !day.weeklyOff);
        const chips: { label: string; value: string; ask: string }[] = [];
        if (today && today.records.length > 0) {
          const present = today.records.filter((r) => r.status === "on_time" || r.status === "late").length;
          chips.push({
            label: "Present today",
            value: `${present}/${today.records.length}`,
            ask: "Summarize today's attendance",
          });
        }
        const totals = data.taskTotals;
        if (totals && totals.overdue > 0) {
          chips.push({ label: "Overdue tasks", value: String(totals.overdue), ask: "Which tasks are overdue?" });
        }
        if (totals && totals.pending > 0) {
          chips.push({ label: "Pending tasks", value: String(totals.pending), ask: "Which tasks need attention?" });
        }
        setStats(chips);
      })
      .catch(() => {
        if (alive) setStats([]);
      });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return stats;
}

interface Props {
  role: UserRole;
  firstName: string;
  messages: IrisMessage[];
  busy: boolean;
  locked: boolean;
  /** True while voice typing is recording or transcribing; sending waits for the text. */
  listening: boolean;
  draft: string;
  inputId: string;
  onDraftChange: (value: string) => void;
  onSend: (value: string) => void;
  onTranscript: (text: string) => void;
  onVoiceNote: (audio: Blob) => void;
  onListeningChange: (active: boolean) => void;
  onStop: () => void;
  capabilities?: IrisCapabilities;
  /** Why attaching is impossible, shown next to a disabled attach button. */
  attachmentNotice?: string;
  pendingAttachments?: PendingAttachment[];
  onAttachFiles?: (files: File[]) => void;
  onRemoveAttachment?: (localId: string) => void;
  onRetryAttachment?: (localId: string) => void;
  onRetryLast?: () => void;
}
export function ChatBody({
  role,
  firstName,
  messages,
  busy,
  locked,
  listening,
  draft,
  inputId,
  onDraftChange,
  onSend,
  onTranscript,
  onVoiceNote,
  onListeningChange,
  onStop,
  capabilities,
  attachmentNotice,
  pendingAttachments = [],
  onAttachFiles,
  onRemoveAttachment,
  onRetryAttachment,
  onRetryLast,
}: Props) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const following = React.useRef(true);
  const [away, setAway] = React.useState(false);
  const stats = useAdminStats(role === "admin" && messages.length === 0);
  const jump = () => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
    following.current = true;
    setAway(false);
  };
  React.useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      if (!messages.length) {
        node.scrollTop = 0;
        return;
      }
      if (following.current) node.scrollTop = node.scrollHeight;
      else setAway(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);
  React.useEffect(() => {
    const node = textareaRef.current;
    if (node) {
      node.style.height = "auto";
      // About eight lines, then the box scrolls.
      node.style.height = `${Math.min(200, node.scrollHeight)}px`;
    }
  }, [draft]);
  const attachmentsEnabled = Boolean(capabilities?.images || capabilities?.videos);
  const isUploading = pendingAttachments.some((a) => a.status === "uploading");
  const hasReadyAttachments = pendingAttachments.some((a) => a.status === "ready");
  const acceptTypes = [
    ...(capabilities?.images ? ["image/jpeg", "image/png", "image/webp"] : []),
    ...(capabilities?.videos ? ["video/mp4", "video/quicktime", "video/webm"] : []),
  ].join(",");

  const send = (text: string) => {
    if (locked || listening || isUploading) return;
    if (!text.trim() && !hasReadyAttachments) return;
    following.current = true;
    setAway(false);
    onSend(text);
  };
  const canSend = !(locked || isUploading || (!draft.trim() && !hasReadyAttachments) || listening);
  const hint =
    draft.length >= 1800 ? `${draft.length} / 2000` : (attachmentNotice ?? null);
  const lastIndex = messages.length - 1;

  return (
    <div className="ic flex min-h-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          data-testid="message-scroll"
          onScroll={() => {
            if (scrollRef.current) {
              following.current = nearChatBottom(scrollRef.current);
              if (following.current) setAway(false);
              else if (messages.length > 0) setAway(true);
            }
          }}
          className="nice-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-4 pt-4 sm:px-6"
        >
          {messages.length === 0 ? (
            <div className="ic-empty mx-auto w-full max-w-[800px]">
              <div className="ic-empty-inner">
                <span className="ic-empty-orb">
                  <Orb size={48} breathe ready />
                </span>
                <p className="ic-brand ic-empty-title">Istiak AI</p>
                <p className="ic-eyebrow ic-empty-eyebrow">A little clarity for your day</p>
                <h1 className="ic-empty-greet">
                  Hi {firstName}, what would you like to know?
                </h1>
                {stats.length > 0 && (
                  <div className="ic-scroll-x ic-empty-stats" aria-label="Today at a glance">
                    {stats.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={locked}
                        onClick={() => send(chip.ask)}
                        className="ic-chip"
                      >
                        {chip.label} <b className="tabular-nums">{chip.value}</b>
                      </button>
                    ))}
                  </div>
                )}
                <div className="ic-empty-grid">
                  {SUGGESTIONS[role].map((item) => (
                    <button
                      type="button"
                      key={item.text}
                      disabled={locked}
                      onClick={() => send(item.text)}
                      className="ic-glass-soft ic-sug"
                    >
                      <span className="ic-ic">
                        <Icon name={item.icon} size={14} />
                      </span>
                      <span className="min-w-0">
                        <span className="g block">{item.group}</span>
                        <span className="ti block">{item.title}</span>
                        <span className="h block">{item.hint}</span>
                      </span>
                    </button>
                  ))}
                  {capabilities?.images && (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => fileInputRef.current?.click()}
                      className="ic-glass-soft ic-sug ic-sug-wide"
                    >
                      <span className="ic-ic">
                        <Icon name="image" size={14} />
                      </span>
                      <span className="min-w-0">
                        <span className="g block">Screenshot</span>
                        <span className="ti block">Upload a screenshot and ask Istiak AI about it</span>
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div
              className="mx-auto flex max-w-[800px] flex-col gap-[26px]"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {messages.map((message, idx) => {
                const next = messages[idx + 1];
                const previous = messages[idx - 1];
                const analyzingMedia =
                  message.role === "user" &&
                  Boolean(message.attachments?.length) &&
                  Boolean(next?.streaming && !next.content);
                const label = message.createdAt ? dayLabel(message.createdAt) : null;
                const previousLabel = previous?.createdAt ? dayLabel(previous.createdAt) : null;
                const isLast = idx === lastIndex;
                return (
                  <React.Fragment key={String(message.id)}>
                    {label && label !== previousLabel && <div className="ic-sep">{label}</div>}
                    <MessageBubble
                      message={message}
                      role={role}
                      analyzingMedia={analyzingMedia}
                      userText={previous?.role === "user" ? previous.content : ""}
                      onRetry={isLast && onRetryLast ? onRetryLast : undefined}
                      onRegenerate={isLast && onRetryLast && !busy ? onRetryLast : undefined}
                    />
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
        {away && (
          <button
            type="button"
            onClick={jump}
            className="ic-glass absolute bottom-3 left-1/2 flex h-10 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold text-[#b9ddf7]"
          >
            <Icon name="arrowDown" size={16} stroke={2} />
            Jump to latest
          </button>
        )}
      </div>
      <form
        className="ic-safe-bottom shrink-0 px-4 pt-1 sm:px-6"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <div className="mx-auto w-full max-w-[800px]">
          <div
            onDragOver={(e) => {
              if (!attachmentsEnabled && !attachmentNotice) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              if (!attachmentsEnabled && !attachmentNotice) return;
              e.preventDefault();
              setDragging(false);
              const dropped = Array.from(e.dataTransfer.files);
              if (dropped.length) onAttachFiles?.(dropped);
            }}
            className="ic-glass ic-composer relative flex flex-col gap-2 rounded-[20px] px-3 pb-2.5 pt-3"
          >
            {dragging && (
              <div
                aria-hidden="true"
                className="ic-drop-glow pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-[20px] border border-dashed border-[#7fc0ee]/60 bg-[#0a1d3d]/80 text-sm font-semibold text-[#b9ddf7]"
              >
                <Icon name="upload" size={18} />
                Drop image to attach
              </div>
            )}
            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2 px-1">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.localId}
                    className={cn(
                      "ic-reveal relative flex w-48 items-center gap-2 rounded-xl border p-1.5 text-xs",
                      att.status === "error"
                        ? "border-[#f87171]/50 bg-[#f87171]/10 text-[#fca5a5]"
                        : "border-[#b9ddf7]/15 bg-[#071631]/60 text-[#eaf1fb]",
                    )}
                  >
                    {att.kind === "image" ? (
                      <img src={att.previewUrl} alt={att.name} className="size-10 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <div className="flex size-10 shrink-0 flex-col items-center justify-center rounded-lg bg-black/30 text-[10px] text-[#7fc0ee]">
                        <Icon name="doc" size={16} />
                        {att.durationSeconds ? <span>{formatDuration(att.durationSeconds)}</span> : null}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <p className="truncate text-[11px] font-medium">{att.name}</p>
                        {att.status === "ready" && (
                          <span className="text-[#25d366]" aria-label="Uploaded">
                            <Icon name="check" size={12} stroke={2} />
                          </span>
                        )}
                      </div>
                      {att.status === "uploading" && (
                        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            className="h-full w-full origin-left bg-[#7fc0ee] transition-transform duration-150"
                            style={{ transform: `scaleX(${Math.max(0.05, att.progress / 100)})` }}
                          />
                        </div>
                      )}
                      {att.status === "error" && <p className="truncate text-[10px]">{att.error}</p>}
                    </div>
                    {att.status === "error" && att.file && onRetryAttachment && (
                      <button
                        type="button"
                        onClick={() => onRetryAttachment(att.localId)}
                        aria-label={`Retry ${att.name}`}
                        className="ic-ibtn ic-ibtn-sm"
                      >
                        <Icon name="regenerate" size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment?.(att.localId)}
                      aria-label={`Remove ${att.name}`}
                      className="ic-ibtn ic-ibtn-sm"
                    >
                      <Icon name="close" size={14} stroke={2} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <label htmlFor={inputId} className="sr-only">
              Message Istiak AI
            </label>
            <textarea
              ref={textareaRef}
              id={inputId}
              value={draft}
              lang={replyLanguage(draft) === "bn" ? "bn" : undefined}
              readOnly={listening}
              aria-busy={listening}
              maxLength={IRIS_MAX_MESSAGE_CHARS}
              rows={1}
              onChange={(e) => onDraftChange(e.target.value)}
              onPaste={(e) => {
                if (!attachmentsEnabled && !attachmentNotice) return;
                const pasted = Array.from(e.clipboardData.files);
                if (pasted.length) {
                  e.preventDefault();
                  onAttachFiles?.(pasted);
                }
              }}
              onKeyDown={(e) => {
                if (sendsOnEnter(e.key, e.shiftKey, e.nativeEvent.isComposing)) {
                  e.preventDefault();
                  send(draft);
                }
              }}
              placeholder="Ask Istiak AI anything about your workspace…"
              className="max-h-[200px] min-h-7 w-full resize-none bg-transparent px-1.5 pt-1 text-[15px] leading-[1.6] text-[#eaf1fb] outline-none placeholder:text-[#8ba0c2]"
            />
            <div className="flex items-center gap-1">
              <div className="flex min-w-0 flex-1 items-center gap-0.5">
                {!attachmentsEnabled && attachmentNotice && (
                  <button
                    type="button"
                    disabled
                    aria-label="Attach image or video (unavailable)"
                    title={attachmentNotice}
                    className="ic-ibtn"
                  >
                    <Icon name="attach" size={20} />
                  </button>
                )}
                {attachmentsEnabled && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={acceptTypes}
                      aria-label="Choose image or video attachment"
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        if (files.length) onAttachFiles?.(files);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy || locked}
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Attach image or video"
                      title="Attach"
                      className="ic-ibtn"
                    >
                      <Icon name="attach" size={20} />
                    </button>
                  </>
                )}
                <SpeechToText
                  disabled={busy || locked}
                  onAudio={onVoiceNote}
                  onTranscript={onTranscript}
                  onActiveChange={onListeningChange}
                />
                {!listening && (
                  <span
                    className={cn(
                      "ml-1.5 min-w-0 items-center gap-1 text-xs text-[#8ba0c2]",
                      hint ? "flex" : "hidden sm:flex",
                    )}
                  >
                    {hint ?? (
                      <>
                        <span className="ic-kbd">Shift</span> + <span className="ic-kbd">Enter</span> for a new line
                      </>
                    )}
                  </span>
                )}
              </div>
              {busy ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop"
                  title="Stop"
                  className="ic-btn ic-btn-primary size-11 !rounded-xl !p-0"
                >
                  <Icon name="stop" size={18} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="Send message"
                  title="Send"
                  style={canSend ? undefined : { opacity: 0.45, boxShadow: "none" }}
                  className="ic-btn ic-btn-primary size-11 !rounded-xl !p-0"
                >
                  <Icon name="send" size={20} stroke={2} />
                </button>
              )}
            </div>
          </div>
          <p className="mb-2 mt-2 text-center text-xs text-[#8ba0c2]">
            Istiak AI can make mistakes. Double-check important numbers.
          </p>
        </div>
      </form>
    </div>
  );
}
