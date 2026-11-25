"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, Copy, Square, Volume2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { IRIS_MAX_MESSAGE_CHARS } from "@/lib/iris/chat-logic";
import { nearChatBottom, sendsOnEnter } from "@/lib/iris/history";
import type { IrisMessage, IrisTaskDraftBatchPayload } from "@/lib/iris/types";
import type { UserRole } from "@/types";
import { SpeechToText } from "@/features/speech-to-text";
import { DraftCards } from "./draft-cards";
import { IrisAvatar } from "./iris-avatar";

const EXAMPLES = {
  admin: [
    "Rahim: fix the login bug today, 4 hours",
    "Assign a task to Karim: Redesign banners, 2 days",
    "Summarize today's attendance",
    "Which tasks need attention?",
    "Schedule a meeting with Sadia tomorrow at 3 PM",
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
}: {
  message: IrisMessage;
  role?: UserRole;
}) {
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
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
  return (
    <article
      className={cn("group flex items-start gap-3", user && "flex-row-reverse")}
      aria-label={user ? "Your message" : "Iris answer"}
    >
      {!user && <IrisAvatar size="sm" className="mt-1 shrink-0" />}
      <div className={cn("flex min-w-0 max-w-[88%] flex-col", user && "items-end")}>
        <div
          className={cn(
            "min-w-0 max-w-full rounded-2xl border px-4 py-3 text-sm leading-7 text-white [overflow-wrap:anywhere]",
            user ? "rounded-tr-sm border-sky/25 bg-sky/15" : "glass-tint rounded-tl-sm border-white/10",
          )}
        >
          {message.streaming && !message.content ? (
            <span
              role="status"
              aria-label="Iris is thinking"
              className="inline-flex items-center gap-1.5 py-1"
            >
              {[0, 1, 2].map((index) => (
                <span
                  key={index}
                  className="size-1.5 animate-pulse rounded-full bg-sky-text"
                  style={{ animationDelay: `${index * 140}ms` }}
                />
              ))}
              <span className="ml-2 text-xs text-muted">{message.status ?? "Thinking…"}</span>
            </span>
          ) : user ? (
            <p className="whitespace-pre-wrap">{message.content}</p>
          ) : draftBatch ? (
            <DraftCards payload={draftBatch} role={role} />
          ) : (
            <div className="space-y-3 [&_p]:whitespace-pre-wrap [&_strong]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-navy/70 [&_pre]:p-3 [&_code]:font-mono [&_code]:text-xs [&_table]:w-full [&_th]:border [&_th]:border-white/15 [&_th]:px-3 [&_th]:py-1 [&_td]:border [&_td]:border-white/15 [&_td]:px-3 [&_td]:py-1 [&_a]:text-sky-text">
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
  onListeningChange: (active: boolean) => void;
  onStop: () => void;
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
  onListeningChange,
  onStop,
}: Props) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [speechPreview, setSpeechPreview] = React.useState("");
  const shownDraft =
    listening && speechPreview ? [draft.trim(), speechPreview].filter(Boolean).join(" ") : draft;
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
      if (following.current) node.scrollTop = node.scrollHeight;
      else if (messages.length) setNewMessages(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);
  React.useEffect(() => {
    const node = textareaRef.current;
    if (node) {
      node.style.height = "auto";
      node.style.height = `${Math.min(168, node.scrollHeight)}px`;
    }
  }, [shownDraft]);
  const send = (text: string) => {
    if (locked || listening || !text.trim()) return;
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
            <div className="mx-auto flex min-h-full max-w-[760px] flex-col items-center justify-center px-1 py-6 text-center">
              <div className="-my-2 scale-75 sm:my-0 sm:scale-100">
                <IrisAvatar size="lg" />
              </div>
              <p className="mt-5 hidden text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-text sm:block">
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
              </div>
            </div>
          ) : (
            <div
              className="mx-auto max-w-[760px] space-y-5"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {messages.map((message) => (
                <MessageBubble key={message.id} message={message} role={role} />
              ))}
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
          <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-2 focus-within:border-sky/40 focus-within:ring-2 focus-within:ring-sky/10">
            <label htmlFor={inputId} className="sr-only">
              Message Iris
            </label>
            <textarea
              ref={textareaRef}
              id={inputId}
              value={shownDraft}
              readOnly={listening}
              aria-busy={listening}
              maxLength={IRIS_MAX_MESSAGE_CHARS}
              rows={1}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (sendsOnEnter(e.key, e.shiftKey, e.nativeEvent.isComposing)) {
                  e.preventDefault();
                  send(draft);
                }
              }}
              placeholder="Ask Iris anything about your workspace…"
              className="max-h-[168px] min-h-10 w-full resize-none bg-transparent px-2 py-2 text-sm leading-6 text-white outline-none placeholder:text-muted"
            />
            <div className="flex items-center gap-2">
              <p className="flex-1 px-2 text-[10px] text-muted">
                {draft.length >= 1800 ? `${draft.length} / 2000` : "Shift + Enter for a new line"}
              </p>
              <SpeechToText
                disabled={busy || locked}
                onTranscript={onTranscript}
                onPreview={setSpeechPreview}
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
                  disabled={locked || !draft.trim() || listening}
                  aria-label="Send message"
                  className="gloss rounded-xl border border-white/30 p-2 text-navy disabled:opacity-40"
                >
                  <ArrowUp className="size-4" />
                </button>
              )}
            </div>
          </div>
          <p className="mt-2 text-center text-[10px] text-muted">
            Iris can make mistakes. Check important details.
          </p>
        </div>
      </form>
    </>
  );
}
