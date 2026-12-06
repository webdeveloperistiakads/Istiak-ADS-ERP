"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, Copy, Film, Paperclip, RotateCcw, Square, Volume2, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { IRIS_MAX_MESSAGE_CHARS } from "@/lib/iris/chat-logic";
import { nearChatBottom, sendsOnEnter } from "@/lib/iris/history";
import type { IrisAttachment, IrisCapabilities, IrisMessage, IrisTaskDraftBatchPayload } from "@/lib/iris/types";
import type { UserRole } from "@/types";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { SpeechToText } from "@/features/speech-to-text";
import { DraftCards } from "./draft-cards";
import { BrandName } from "./brand-name";
import { IrisAvatar } from "./iris-avatar";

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

/** Bangla when the user's last message has Bengali letters, English otherwise. */
export function replyLanguage(userText: string): "bn" | "en" {
  return /[ঀ-৿]/.test(userText) ? "bn" : "en";
}

/**
 * The "working on it" state: a glass bubble with a shimmering status line that rotates every
 * few seconds. A real step from the server (e.g. "Checking attendance…") replaces the rotation.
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
    <span role="status" aria-live="polite" className="flex min-w-[9rem] flex-col gap-0.5 py-0.5" lang={lang}>
      <span key={label} className="animate-iris-status iris-shimmer-text text-sm font-medium">
        {label}
      </span>
      {almost && (
        <span className="animate-iris-status text-xs text-muted">{ALMOST_THERE[lang]}</span>
      )}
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

const EXAMPLES = {
  admin: [
    "Create a task: Fix the login bug today, 4 hours",
    "Assign a task: Redesign banners, 2 days",
    "Summarize today's attendance",
    "Which tasks need attention?",
    "Schedule a meeting tomorrow at 3 PM",
    "Explain this month's payroll",
  ],
  employee: [
    "Create a task: Redesign landing page banner, 3 hours",
    "Task: Write monthly client report by tomorrow",
    "What are my open tasks?",
    "Summarize my attendance",
    "How many leave days do I have?",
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

export function MessageBubble({
  message,
  role = "employee",
  analyzingMedia = false,
  userText = "",
  onRetry,
}: {
  message: IrisMessage;
  role?: UserRole;
  analyzingMedia?: boolean;
  /** The question this answer belongs to; picks the language of the thinking text. */
  userText?: string;
  onRetry?: () => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
  const [lightbox, setLightbox] = React.useState<IrisAttachment | null>(null);
  const user = message.role === "user";
  const draftBatch = !user && message.content ? parseTaskDrafts(message.content) : null;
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
  const speak = () => {
    if (!("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(message.content);
    utterance.lang = /[\u0980-\u09FF]/.test(message.content) ? "bn-BD" : "en-US";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };
  const isOfflineOrError =
    !user &&
    !message.streaming &&
    Boolean(onRetry) &&
    (String(message.id).startsWith("failed-") || /offline right now|unavailable right now/i.test(message.content));
  return (
    <article
      className={cn("animate-iris-msg group flex items-start gap-3", user && "flex-row-reverse")}
      aria-label={user ? "Your message" : "Istiak AI answer"}
    >
      {!user && (
        <IrisAvatar size="sm" className="mt-1 shrink-0" thinking={message.streaming && !message.content} />
      )}
      <div className={cn("flex min-w-0 max-w-[88%] flex-col", user && "items-end")}>
        <div
          className={cn(
            "min-w-0 max-w-full rounded-2xl border px-4 py-3 text-sm leading-7 text-white [overflow-wrap:anywhere]",
            user ? "rounded-tr-sm border-sky/25 bg-sky/15" : "glass-tint rounded-tl-sm border-white/10",
          )}
        >
          {message.streaming && !message.content ? (
            <ThinkingIndicator status={message.status} lang={replyLanguage(userText)} />
          ) : user ? (
            <div className="space-y-2">
              {message.attachments && message.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {message.attachments.map((att) =>
                    att.kind === "image" ? (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => setLightbox(att)}
                        aria-label={`View ${att.name}`}
                        className={cn(
                          "overflow-hidden rounded-lg border border-white/15 bg-black/20 transition-opacity hover:opacity-90",
                          analyzingMedia && "iris-media-shimmer",
                        )}
                      >
                        <img
                          src={att.url}
                          alt={att.name}
                          className="h-24 w-24 object-cover"
                        />
                      </button>
                    ) : (
                      <div
                        key={att.id}
                        className={cn(
                          "w-full max-w-xs overflow-hidden rounded-lg border border-white/15 bg-black/30",
                          analyzingMedia && "iris-media-shimmer",
                        )}
                      >
                        <video
                          controls
                          preload="metadata"
                          src={att.url}
                          className="max-h-48 w-full"
                        />
                      </div>
                    ),
                  )}
                </div>
              )}
              {message.content ? (
                <p lang={replyLanguage(message.content) === "bn" ? "bn" : undefined} className="whitespace-pre-wrap">
                  {message.content}
                </p>
              ) : null}
              <Dialog open={Boolean(lightbox)} onOpenChange={(open) => !open && setLightbox(null)}>
                <DialogContent title={lightbox?.name ?? "Image preview"} description="Attached image">
                  {lightbox && (
                    <img
                      src={lightbox.url}
                      alt={lightbox.name}
                      className="max-h-[75vh] w-full rounded-lg object-contain"
                    />
                  )}
                </DialogContent>
              </Dialog>
            </div>
          ) : draftBatch ? (
            <DraftCards payload={draftBatch} role={role} />
          ) : (
            <div
              lang={replyLanguage(message.content) === "bn" ? "bn" : undefined}
              className="animate-iris-reveal space-y-3 [&_p]:whitespace-pre-wrap [&_strong]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-navy/70 [&_pre]:p-3 [&_code]:font-mono [&_code]:text-xs [&_table]:w-full [&_th]:border [&_th]:border-white/15 [&_th]:px-3 [&_th]:py-1 [&_td]:border [&_td]:border-white/15 [&_td]:px-3 [&_td]:py-1 [&_a]:text-sky-text"
            >
              <ReactMarkdown
                remarkPlugins={MARKDOWN_PLUGINS}
                skipHtml
                components={{
                  table: ({ children }) => (
                    <div className="max-w-full overflow-x-auto">
                      <table>{children}</table>
                    </div>
                  ),
                  a: ({ href, children }) => {
                    const isInternal = href && (href.startsWith("/") || href.startsWith("#"));
                    if (isInternal) {
                      return (
                        <Link
                          href={href}
                          className="inline-flex items-center gap-1 font-medium text-sky-text underline hover:text-white"
                        >
                          {children}
                        </Link>
                      );
                    }
                    return (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-sky-text underline hover:text-white"
                      >
                        {children}
                      </a>
                    );
                  },
                }}
              >
                {message.content}
              </ReactMarkdown>
            </div>
          )}
        </div>
        <div className="mt-1.5 flex min-h-5 flex-wrap items-center gap-3 text-[10px] text-muted">
          {isOfflineOrError && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="flex items-center gap-1 rounded border border-sky/30 bg-sky/10 px-2 py-0.5 text-sky-text transition-colors hover:bg-sky/20 hover:text-white"
            >
              <RotateCcw className="size-3" />
              Retry
            </button>
          )}
          {!user && message.content && !message.streaming && !draftBatch && (
            <>
              <button
                type="button"
                onClick={() => void copy()}
                className="flex items-center gap-1 rounded px-1 py-0.5 hover:bg-white/5 hover:text-white"
              >
                {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={speak}
                className="flex items-center gap-1 rounded px-1 py-0.5 hover:bg-white/5 hover:text-white"
              >
                <Volume2 className="size-3" />
                Read aloud
              </button>
            </>
          )}
          {message.createdAt && (
            <time
              dateTime={message.createdAt}
              className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
            >
              {new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </time>
          )}
          {copyError && <span role="alert">Could not copy. Please select the text and copy it.</span>}
        </div>
      </div>
    </article>
  );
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
  const [newMessages, setNewMessages] = React.useState(false);
  const jump = () => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
    following.current = true;
    setNewMessages(false);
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
      else setNewMessages(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);
  React.useEffect(() => {
    const node = textareaRef.current;
    if (node) {
      node.style.height = "auto";
      node.style.height = `${Math.min(168, node.scrollHeight)}px`;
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
    setNewMessages(false);
    onSend(text);
  };
  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          data-testid="message-scroll"
          onScroll={() => {
            if (scrollRef.current) {
              following.current = nearChatBottom(scrollRef.current);
              if (following.current) setNewMessages(false);
            }
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-6 sm:px-6"
        >
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-[760px] flex-col items-center px-1 py-6 text-center">
              <div className="my-auto flex w-full flex-col items-center">
              <div className="-my-2 scale-75 sm:my-0 sm:scale-100">
                <IrisAvatar size="lg" />
              </div>
              <p className="mt-4 text-3xl text-white">
                <BrandName />
              </p>
              <p className="mt-3 hidden text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-text sm:block">
                A little clarity for your day
              </p>
              <h1 className="mt-3 max-w-lg text-xl font-semibold leading-relaxed text-white sm:text-2xl">
                Hi {firstName}, what would you like to know?
              </h1>
              <p className="mt-2 max-w-sm text-xs leading-6 text-muted">
                Ask about your{" "}
                {role === "admin"
                  ? "team, attendance, tasks or payroll"
                  : "tasks, attendance, leave or salary"}
                .
              </p>
              <div className="mt-5 grid w-full max-w-lg grid-cols-2 gap-2 sm:mt-7">
                {EXAMPLES[role].map((example) => (
                  <button
                    type="button"
                    key={example}
                    disabled={locked}
                    onClick={() => send(example)}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left text-xs leading-5 text-body transition-colors hover:border-sky/30 hover:bg-sky-soft"
                  >
                    <span>{example}</span>
                    <ArrowUp className="size-3 shrink-0 rotate-45 text-sky-text" />
                  </button>
                ))}
                {capabilities?.images && (
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => fileInputRef.current?.click()}
                    className="col-span-2 flex items-center justify-between gap-3 rounded-xl border border-sky/25 bg-sky/10 px-4 py-3 text-left text-xs leading-5 text-sky-text transition-colors hover:border-sky/40 hover:bg-sky/15"
                  >
                    <span>Upload a screenshot and ask Istiak AI about it</span>
                    <Paperclip className="size-3.5 shrink-0" />
                  </button>
                )}
              </div>
              </div>
            </div>
          ) : (
            <div
              className="mx-auto max-w-[760px] space-y-5"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {messages.map((message, idx) => {
                const next = messages[idx + 1];
                const isLast = idx === messages.length - 1;
                const analyzingMedia =
                  message.role === "user" &&
                  Boolean(message.attachments?.length) &&
                  Boolean(next?.streaming && !next.content);
                return (
                  <MessageBubble
                    key={String(message.id)}
                    message={message}
                    role={role}
                    analyzingMedia={analyzingMedia}
                    userText={messages[idx - 1]?.role === "user" ? messages[idx - 1].content : ""}
                    onRetry={isLast && onRetryLast ? onRetryLast : undefined}
                  />
                );
              })}
            </div>
          )}
        </div>
        {newMessages && (
          <button
            type="button"
            onClick={jump}
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-sky/40 bg-navy px-4 py-2 text-xs text-sky-text shadow-lg"
          >
            <ArrowDown className="size-3" />
            New messages
          </button>
        )}
      </div>
      <form
        className="shrink-0 border-t border-line-soft px-3 pb-3 pt-3 sm:px-5 sm:pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <div className="mx-auto max-w-[760px]">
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
            className={cn(
              "rounded-2xl border bg-white/[0.04] p-2 focus-within:border-sky/40 focus-within:ring-2 focus-within:ring-sky/10",
              dragging ? "border-sky/60 bg-sky/10" : "border-white/15",
            )}
          >
            {pendingAttachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2 px-1">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.localId}
                    className={cn(
                      "animate-pop relative flex w-44 items-center gap-2 rounded-xl border p-1.5 text-xs",
                      att.status === "error"
                        ? "border-danger/50 bg-danger/10 text-danger-text"
                        : "border-white/15 bg-white/[0.05] text-white",
                    )}
                  >
                    {att.kind === "image" ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="size-10 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex size-10 shrink-0 flex-col items-center justify-center rounded-lg bg-black/30 text-[10px] text-sky-text">
                        <Film className="size-4" />
                        {att.durationSeconds ? <span>{formatDuration(att.durationSeconds)}</span> : null}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <p className="truncate text-[11px] font-medium">{att.name}</p>
                        {att.status === "ready" && (
                          <Check className="size-3 shrink-0 text-success-text" aria-label="Uploaded" />
                        )}
                      </div>
                      {att.status === "uploading" && (
                        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            className="h-full w-full origin-left bg-sky-text transition-transform duration-150"
                            style={{ transform: `scaleX(${Math.max(0.05, att.progress / 100)})` }}
                          />
                        </div>
                      )}
                      {att.status === "error" && (
                        <p className="truncate text-[10px] text-danger-text">{att.error}</p>
                      )}
                    </div>
                    {att.status === "error" && att.file && onRetryAttachment && (
                      <button
                        type="button"
                        onClick={() => onRetryAttachment(att.localId)}
                        aria-label={`Retry ${att.name}`}
                        className="rounded-full p-1 text-sky-text hover:bg-white/10 hover:text-white"
                      >
                        <RotateCcw className="size-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment?.(att.localId)}
                      aria-label={`Remove ${att.name}`}
                      className="rounded-full p-0.5 text-muted hover:bg-white/10 hover:text-white"
                    >
                      <X className="size-3.5" />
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
              className="max-h-[168px] min-h-10 w-full resize-none bg-transparent px-2 py-2 text-sm leading-6 text-white outline-none placeholder:text-muted"
            />
            <div className="flex items-center gap-2">
              <p className="flex-1 px-2 text-[10px] text-muted">
                {draft.length >= 1800
                  ? `${draft.length} / 2000`
                  : (attachmentNotice ?? "Shift + Enter for a new line")}
              </p>
              {!attachmentsEnabled && attachmentNotice && (
                <button
                  type="button"
                  disabled
                  aria-label="Attach image or video (unavailable)"
                  title={attachmentNotice}
                  className="flex h-9 cursor-not-allowed items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-2.5 text-body opacity-40"
                >
                  <Paperclip className="size-4" />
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
                    title="Attach image or video"
                    className="flex h-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-2.5 text-body transition-colors hover:border-sky/40 hover:text-white disabled:opacity-40"
                  >
                    <Paperclip className="size-4" />
                  </button>
                </>
              )}
              <SpeechToText
                disabled={busy || locked}
                onAudio={onVoiceNote}
                onTranscript={onTranscript}
                onActiveChange={onListeningChange}
              />
              {busy ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="flex items-center gap-1.5 rounded-xl border border-white/20 px-3 py-2 text-xs text-white"
                >
                  <Square className="size-3" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={locked || isUploading || (!draft.trim() && !hasReadyAttachments) || listening}
                  aria-label="Send message"
                  className="gloss rounded-xl border border-white/30 p-2 text-navy transition-transform duration-150 active:scale-95 disabled:opacity-40"
                >
                  <ArrowUp className="size-4" />
                </button>
              )}
            </div>
          </div>
          <p className="mt-2 text-center text-[10px] text-muted">
            Istiak AI can make mistakes. Check important details.
          </p>
        </div>
      </form>
    </>
  );
}
