"use client";

import { ArrowUp, Maximize2, Mic, Plus, Square, Trash2, Volume2, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types";
import {
  IRIS_MAX_MESSAGE_CHARS,
  applyIrisToken,
  beginIrisReply,
  cleanIrisMessage,
  failIrisReply,
  finishIrisReply,
  validateIrisMessage,
} from "@/lib/iris/chat-logic";
import { irisClient } from "@/lib/iris/client";
import type { IrisConversationSummary, IrisMessage } from "@/lib/iris/types";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ConversationList } from "./conversation-list";
import { IrisAvatar } from "./iris-avatar";

const EXAMPLES = ["iris.exampleOne", "iris.exampleTwo", "iris.exampleThree"] as const;

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-1.5" role="status" aria-label={t("iris.thinking")}>
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="size-1.5 animate-pulse rounded-full bg-sky-text"
          style={{ animationDelay: `${index * 140}ms` }}
        />
      ))}
      <span className="ml-1.5 text-xs text-muted">{t("iris.thinking")}</span>
    </span>
  );
}

function MessageBubble({ message, canSpeak }: { message: IrisMessage; canSpeak: boolean }) {
  const isUser = message.role === "user";
  const speak = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !message.content) return;
    const utterance = new SpeechSynthesisUtterance(message.content);
    utterance.lang = /[\u0980-\u09FF]/.test(message.content) ? "bn-BD" : "en-US";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className={cn("flex items-start gap-2.5", isUser && "flex-row-reverse")}>
      {!isUser && <IrisAvatar size="sm" className="mt-0.5" />}
      <div className={cn("flex max-w-[86%] min-w-0 flex-col", isUser && "items-end")}>
        <div
          className={cn(
            "rounded-[16px] border px-3.5 py-2.5 text-sm leading-6 text-white",
            isUser
              ? "border-sky/30 bg-sky/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
              : "glass-tint border-white/10",
          )}
        >
          {message.streaming && !message.content ? (
            <ThinkingDots />
          ) : (
            <p className="whitespace-pre-wrap break-words">{message.content}</p>
          )}
        </div>
        {!isUser && canSpeak && message.content && !message.streaming ? (
          <button
            type="button"
            onClick={speak}
            aria-label={t("iris.speak")}
            title={t("iris.speak")}
            className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-white/5 hover:text-white"
          >
            <Volume2 className="size-3" />
            {t("iris.speak")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function IrisChat({
  role,
  compact = false,
  onClose,
  className,
}: {
  role: UserRole;
  compact?: boolean;
  onClose?: () => void;
  className?: string;
}) {
  const inputId = React.useId();
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const [drawer, setDrawer] = React.useState(false);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<Set<string>>(new Set());
  const [rows, setRows] = React.useState<IrisConversationSummary[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<IrisMessage[]>([]);
  const [draft, setDraft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [voiceEnabled, setVoiceEnabled] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const fullHref = role === "admin" ? "/admin/iris/" : "/me/iris/";

  React.useEffect(() => {
    void irisClient
      .listConversations()
      .then(setRows)
      .catch(() => setRows([]));
    void irisClient
      .voiceEnabled()
      .then(setVoiceEnabled)
      .catch(() => setVoiceEnabled(false));
  }, []);

  React.useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  React.useEffect(
    () => () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    },
    [],
  );

  const loadConversation = async (id: string) => {
    if (busy) return;
    setDrawer(false);
    setError(null);
    try {
      const detail = await irisClient.getConversation(id);
      if (!detail) {
        setRows((current) => current.filter((row) => row.id !== id));
        return;
      }
      setActiveId(detail.id);
      setMessages(detail.messages);
    } catch {
      setError(t("iris.error"));
    }
  };

  const newChat = () => {
    if (busy) return;
    setDrawer(false);
    setActiveId(null);
    setMessages([]);
    setDraft("");
    setError(null);
  };

  const updateChat = async (id: string, patch: { title?: string; pinned?: boolean }) => {
    if (pending.has(id)) return;
    const original = rows.find((row) => row.id === id);
    if (!original) return;
    const optimistic = {
      ...original,
      ...patch,
      ...(patch.pinned !== undefined ? { pinnedAt: patch.pinned ? new Date().toISOString() : null } : {}),
    };
    setRows((current) => current.map((row) => (row.id === id ? optimistic : row)));
    setPending((current) => new Set(current).add(id));
    try {
      const saved = await irisClient.updateConversation(id, patch);
      setRows((current) => current.map((row) => (row.id === id ? saved : row)));
    } catch {
      setRows((current) => current.map((row) => (row.id === id ? original : row)));
      setError("Could not update this chat. Please try again.");
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  const deleteChat = async (id: string) => {
    const original = rows.find((row) => row.id === id);
    const previousMessages = messages;
    const wasActive = activeId === id;
    setDeleteId(null);
    setRows((current) => current.filter((row) => row.id !== id));
    if (wasActive) newChat();
    setPending((current) => new Set(current).add(id));
    try {
      await irisClient.deleteConversation(id);
    } catch {
      if (original) setRows((current) => [...current, original]);
      if (wasActive) {
        setActiveId(id);
        setMessages(previousMessages);
      }
      setError("Could not delete this chat. Please try again.");
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  const send = async (text: string) => {
    if (busy) return;
    const issue = validateIrisMessage(text);
    if (issue) {
      setError(t(issue === "empty" ? "iris.emptyError" : "iris.longError"));
      return;
    }
    const question = cleanIrisMessage(text);
    setMessages((current) => beginIrisReply(current, question));
    setDraft("");
    setError(null);
    setBusy(true);
    try {
      const result = await irisClient.sendMessage({
        role,
        message: question,
        ...(activeId ? { conversationId: activeId } : {}),
        onToken: (token) => setMessages((current) => applyIrisToken(current, token)),
      });
      setMessages((current) => finishIrisReply(current, result));
      if (result.conversationId) setActiveId(result.conversationId);
      setRows(await irisClient.listConversations());
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(message === "empty" || message === "tooLong" ? t("iris.error") : message || t("iris.error"));
      setMessages((current) => failIrisReply(current, t("iris.error")));
    } finally {
      setBusy(false);
    }
  };

  const toggleVoice = async () => {
    if (listening) {
      recorderRef.current?.stop();
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const audio = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setListening(false);
        chunksRef.current = [];
        try {
          const text = await irisClient.transcribe(audio);
          if (text) setDraft((current) => (current.trim() ? `${current.trim()} ${text}` : text));
        } catch {
          setError(t("iris.transcribeError"));
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setListening(true);
    } catch {
      setError(t("iris.transcribeError"));
      setListening(false);
    }
  };

  const sidebar = (
    <ConversationList
      rows={rows}
      activeId={activeId}
      busy={busy}
      pending={pending}
      onSelect={(id) => void loadConversation(id)}
      onDelete={setDeleteId}
      onUpdate={(id, patch) => void updateChat(id, patch)}
      onNew={newChat}
    />
  );
  const confirmation = (
    <Dialog
      open={Boolean(deleteId)}
      onOpenChange={(open) => {
        if (!open) setDeleteId(null);
      }}
    >
      <DialogContent title="Delete this chat?" description="This can't be undone.">
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setDeleteId(null)}
            className="rounded-button border border-white/15 px-4 py-2 text-sm text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (deleteId) void deleteChat(deleteId);
            }}
            className="rounded-button border border-danger/40 bg-danger/20 px-4 py-2 text-sm text-danger-text"
          >
            Delete chat
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (compact) {
    return (
      <div
        className={cn(
          "glass-strong flex h-[min(560px,calc(100dvh-140px))] w-[min(400px,calc(100vw-24px))] flex-col overflow-hidden rounded-[20px] border border-white/20 shadow-[0_24px_70px_-20px_rgba(2,8,24,0.9)]",
          className,
        )}
        role="dialog"
        aria-label={t("iris.assistant")}
      >
        <div className="flex items-center gap-3 border-b border-line-soft px-4 py-3">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="rounded-lg border border-white/15 px-2 py-1.5 text-xs text-white md:hidden"
          >
            Chats
          </button>
          <IrisAvatar />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white">{t("iris.title")}</p>
            <p className="truncate text-[11px] text-muted">{t("iris.privacy")}</p>
          </div>
          <Link
            href={fullHref}
            onClick={onClose}
            aria-label={t("iris.openFull")}
            title={t("iris.openFull")}
            className="rounded-md p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-white"
          >
            <Maximize2 className="size-4" />
          </Link>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("iris.close")}
              title={t("iris.close")}
              className="rounded-md p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-white"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        {rows.length > 0 ? (
          <div className="flex gap-2 overflow-x-auto border-b border-line-soft px-3 py-2">
            <button
              type="button"
              onClick={newChat}
              className="flex shrink-0 items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-body hover:bg-white/5"
            >
              <Plus className="size-3" /> {t("iris.newChat")}
            </button>
            {rows.slice(0, 8).map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => void loadConversation(row.id)}
                className={cn(
                  "max-w-40 shrink-0 truncate rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                  activeId === row.id
                    ? "border-sky/40 bg-sky-soft text-white"
                    : "border-white/15 text-muted hover:bg-white/5",
                )}
              >
                {row.title}
              </button>
            ))}
          </div>
        ) : null}
        <ChatBody
          role={role}
          messages={messages}
          busy={busy}
          error={error}
          voiceEnabled={voiceEnabled}
          listening={listening}
          draft={draft}
          inputId={inputId}
          scrollRef={scrollRef}
          onDraftChange={setDraft}
          onSend={send}
          onToggleVoice={() => void toggleVoice()}
          onExample={(example) => void send(t(example))}
        />
      </div>
    );
  }

  return (
    <div className={cn("flex min-h-[560px] gap-3", className)}>
      {confirmation}
      <div className="hidden w-64 shrink-0 md:block">{sidebar}</div>
      <Dialog open={drawer} onOpenChange={setDrawer}>
        <DialogContent
          title="Chats"
          className="inset-y-0 left-0 top-0 h-dvh w-[min(320px,90vw)] max-h-dvh translate-x-0 translate-y-0 rounded-l-none p-3"
        >
          {sidebar}
        </DialogContent>
      </Dialog>
      <section className="glass-strong flex min-h-[560px] min-w-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-line-soft">
        <div className="flex items-center gap-3 border-b border-line-soft px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="rounded-lg border border-white/15 px-2 py-1.5 text-xs text-white md:hidden"
          >
            Chats
          </button>
          <IrisAvatar />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white">{t("iris.title")}</p>
            <p className="truncate text-[11px] text-muted">{t("iris.privacy")}</p>
          </div>
          {activeId ? (
            <button
              type="button"
              onClick={() => setDeleteId(activeId)}
              aria-label={t("iris.delete")}
              title={t("iris.delete")}
              className="rounded-md p-2 text-muted transition-colors hover:bg-danger/20 hover:text-danger-text"
            >
              <Trash2 className="size-4" />
            </button>
          ) : null}
        </div>
        <ChatBody
          role={role}
          messages={messages}
          busy={busy}
          error={error}
          voiceEnabled={voiceEnabled}
          listening={listening}
          draft={draft}
          inputId={inputId}
          scrollRef={scrollRef}
          onDraftChange={setDraft}
          onSend={send}
          onToggleVoice={() => void toggleVoice()}
          onExample={(example) => void send(t(example))}
        />
      </section>
    </div>
  );
}

interface ChatBodyProps {
  role: UserRole;
  messages: IrisMessage[];
  busy: boolean;
  error: string | null;
  voiceEnabled: boolean;
  listening: boolean;
  draft: string;
  inputId: string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onDraftChange: (value: string) => void;
  onSend: (value: string) => void;
  onToggleVoice: () => void;
  onExample: (key: (typeof EXAMPLES)[number]) => void;
}

function ChatBody({
  role,
  messages,
  busy,
  error,
  voiceEnabled,
  listening,
  draft,
  inputId,
  scrollRef,
  onDraftChange,
  onSend,
  onToggleVoice,
  onExample,
}: ChatBodyProps) {
  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <IrisAvatar size="lg" />
            <h2 className="type-card mt-4 text-white">{t("iris.welcomeTitle")}</h2>
            <p className="type-body mt-2 max-w-sm text-muted">
              {t(role === "admin" ? "iris.welcomeAdmin" : "iris.welcomeEmployee")}
            </p>
            <div className="mt-5 flex w-full max-w-sm flex-wrap justify-center gap-2">
              {EXAMPLES.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onExample(key)}
                  className="rounded-full border border-sky/30 bg-sky-soft px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-sky/25"
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4" aria-live="polite" aria-relevant="additions text">
            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} canSpeak={voiceEnabled} />
            ))}
          </div>
        )}
      </div>

      <form
        className="border-t border-line-soft p-3 sm:p-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSend(draft);
        }}
      >
        {error ? (
          <p
            role="alert"
            className="mb-2 rounded-button border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger-text"
          >
            {error}
          </p>
        ) : null}
        <label htmlFor={inputId} className="sr-only">
          {t("iris.inputLabel")}
        </label>
        <textarea
          id={inputId}
          value={draft}
          maxLength={IRIS_MAX_MESSAGE_CHARS}
          rows={2}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSend(draft);
            }
          }}
          placeholder={t("iris.placeholder")}
          className="min-h-[56px] w-full resize-none rounded-button border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white outline-none placeholder:text-muted focus:border-sky/50 focus:ring-2 focus:ring-sky/25"
        />
        <div className="mt-2 flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[11px] text-muted">{t("iris.privacy")}</p>
          {voiceEnabled ? (
            <button
              type="button"
              onClick={onToggleVoice}
              aria-label={listening ? t("iris.listening") : t("iris.voice")}
              title={listening ? t("iris.listening") : t("iris.voice")}
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-button border transition-colors",
                listening
                  ? "border-danger/50 bg-danger/20 text-danger-text"
                  : "border-white/15 bg-white/5 text-muted hover:text-white",
              )}
            >
              {listening ? <Square className="size-4" /> : <Mic className="size-4" />}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            aria-label={t("iris.send")}
            title={t("iris.send")}
            className="gloss flex size-9 shrink-0 items-center justify-center rounded-button border border-white/30 text-navy transition-transform active:translate-y-px disabled:opacity-50"
          >
            <ArrowUp className="size-4" strokeWidth={2.5} />
          </button>
        </div>
      </form>
    </>
  );
}
