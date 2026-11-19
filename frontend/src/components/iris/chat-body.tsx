"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Check, Copy, Mic, Square, Volume2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { IRIS_MAX_MESSAGE_CHARS } from "@/lib/iris/chat-logic";
import { nearChatBottom, sendsOnEnter } from "@/lib/iris/history";
import type { IrisMessage } from "@/lib/iris/types";
import type { UserRole } from "@/types";
import { IrisAvatar } from "./iris-avatar";

const EXAMPLES = {
  admin: [
    "How many employees do we have?",
    "Summarize today's attendance",
    "Which tasks need attention?",
    "Explain this month's payroll",
  ],
  employee: [
    "What are my open tasks?",
    "Summarize my attendance",
    "How many leave days do I have?",
    "Explain my salary and points",
  ],
};
const MARKDOWN_PLUGINS = [remarkGfm];

export function MessageBubble({ message }: { message: IrisMessage }) {
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
  const user = message.role === "user";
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
              <span className="ml-2 text-xs text-muted">Thinking</span>
            </span>
          ) : user ? (
            <p className="whitespace-pre-wrap">{message.content}</p>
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
                }}
              >
                {message.content}
              </ReactMarkdown>
            </div>
          )}
        </div>
        <div className="mt-1.5 flex min-h-5 flex-wrap items-center gap-3 text-[10px] text-muted">
          {!user && message.content && !message.streaming && (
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
  voiceEnabled: boolean;
  listening: boolean;
  seconds: number;
  draft: string;
  inputId: string;
  onDraftChange: (value: string) => void;
  onSend: (value: string) => void;
  onToggleVoice: () => void;
  onCancelVoice: () => void;
  onStop: () => void;
}
export function ChatBody({
  role,
  firstName,
  messages,
  busy,
  locked,
  voiceEnabled,
  listening,
  seconds,
  draft,
  inputId,
  onDraftChange,
  onSend,
  onToggleVoice,
  onCancelVoice,
  onStop,
}: Props) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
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
  }, [draft]);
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
                <MessageBubble key={message.id} message={message} />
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
          {listening && (
            <div role="status" className="mb-2 flex items-center gap-2 text-xs text-danger-text">
              <span className="size-2 animate-pulse rounded-full bg-red-500" />
              Recording {seconds}s / 60s
              <button
                type="button"
                onClick={onCancelVoice}
                className="ml-auto rounded px-2 py-1 text-muted hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
          <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-2 focus-within:border-sky/40 focus-within:ring-2 focus-within:ring-sky/10">
            <label htmlFor={inputId} className="sr-only">
              Message Iris
            </label>
            <textarea
              ref={textareaRef}
              id={inputId}
              value={draft}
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
              {voiceEnabled && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onToggleVoice}
                  aria-label={listening ? "Finish recording" : "Record a voice message"}
                  className={cn(
                    "rounded-xl border p-2",
                    listening
                      ? "border-danger/40 bg-danger/20 text-danger-text"
                      : "border-white/10 text-muted hover:text-white",
                  )}
                >
                  {listening ? <Square className="size-4" /> : <Mic className="size-4" />}
                </button>
              )}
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
