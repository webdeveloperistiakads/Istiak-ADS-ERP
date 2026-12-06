"use client";

import Link from "next/link";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types";
import {
  applyIrisStatus,
  applyIrisToken,
  beginIrisReply,
  cleanIrisMessage,
  failIrisReply,
  finishIrisReply,
  validateIrisMessage,
} from "@/lib/iris/chat-logic";
import { irisClient } from "@/lib/iris/client";
import type {
  IrisAttachment,
  IrisCapabilities,
  IrisConversationSummary,
  IrisMessage,
} from "@/lib/iris/types";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useSession } from "@/lib/auth/session";
import { irisTitle } from "@/lib/iris/chat-logic";
import { ChatBody, type PendingAttachment } from "./chat-body";
import { ConversationList, RenameInput } from "./conversation-list";
import { PaneBoundary, ThreadState } from "./thread-state";
import { Icon, Orb } from "./ic-icons";
import "./istiak-chat.css";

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
  const { data: user } = useSession();
  /**
   * Replies that are still being written. They keep running when you open another chat or start
   * a new one: their text is collected here and only drawn while their chat is on screen.
   */
  const streams = React.useRef(
    new Map<number, { convId: string | null; messages: IrisMessage[]; controller: AbortController }>(),
  );
  /** The running reply the pane is showing, if any. */
  const viewSid = React.useRef<number | null>(null);
  const nextSid = React.useRef(0);
  const [renamingHeader, setRenamingHeader] = React.useState(false);
  const [drawer, setDrawer] = React.useState(false);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<Set<string>>(new Set());
  const [rows, setRows] = React.useState<IrisConversationSummary[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<IrisMessage[]>([]);
  const [draft, setDraft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [listening, setListening] = React.useState(false);
  /** Undefined while the server is being asked. */
  const [capabilities, setCapabilities] = React.useState<IrisCapabilities | "unknown">();
  /** The saved chat being opened, until its messages are on screen. */
  const [opening, setOpening] = React.useState<{ id: string; failed: boolean } | null>(null);
  const [paneAttempt, setPaneAttempt] = React.useState(0);
  const openRequest = React.useRef(0);
  const [historyLoading, setHistoryLoading] = React.useState(true);
  const [pendingAttachments, setPendingAttachments] = React.useState<PendingAttachment[]>([]);
  const media = typeof capabilities === "object" ? capabilities : undefined;
  const attachmentNotice =
    capabilities === "unknown"
      ? "Couldn't check image support. Reload to try again."
      : media && !media.images && !media.videos
        ? "Image attachments aren't available on this server."
        : undefined;
  const fullHref = role === "admin" ? "/admin/istiak-ai/" : "/me/istiak-ai/";

  React.useEffect(() => {
    void irisClient
      .listConversations()
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setHistoryLoading(false));
    void irisClient
      .getCapabilities?.()
      .then(setCapabilities)
      .catch(() => setCapabilities("unknown"));
    // A real health check every 60 seconds keeps the orb dot honest.
    const timer = window.setInterval(() => {
      void irisClient
        .getCapabilities?.()
        .then(setCapabilities)
        .catch(() => undefined);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    const running = streams.current;
    return () => running.forEach((entry) => entry.controller.abort());
  }, []);

  // A task confirmed in a chat card marks that chat with the task icon.
  React.useEffect(() => {
    const reload = () => void irisClient.listConversations().then(setRows).catch(() => undefined);
    window.addEventListener("istiak-ai:task-created", reload);
    return () => window.removeEventListener("istiak-ai:task-created", reload);
  }, []);

  const lastVoice = React.useRef<Blob | null>(null);

  const loadConversation = async (id: string) => {
    const running = [...streams.current.entries()].find(([, entry]) => entry.convId === id);
    if (running) {
      // Its reply is still being written: show what has arrived so far and keep following it.
      openRequest.current += 1;
      lastVoice.current = null;
      setDrawer(false);
      setError(null);
      setRenamingHeader(false);
      setOpening(null);
      viewSid.current = running[0];
      setActiveId(id);
      setMessages(running[1].messages);
      setBusy(true);
      return;
    }
    viewSid.current = null;
    setBusy(false);
    // Only the newest selection may fill the pane, however the replies are ordered.
    const request = ++openRequest.current;
    lastVoice.current = null; // a recording belongs to the chat it was made in
    setDrawer(false);
    setError(null);
    setRenamingHeader(false);
    setActiveId(id);
    setMessages([]);
    setOpening({ id, failed: false });
    try {
      const detail = await irisClient.getConversation(id);
      if (request !== openRequest.current) return;
      setOpening(null);
      if (!detail) {
        setRows((current) => current.filter((row) => row.id !== id));
        setActiveId(null);
        setError("That chat no longer exists.");
        return;
      }
      setPaneAttempt((count) => count + 1);
      setMessages(detail.messages);
    } catch {
      if (request === openRequest.current) setOpening({ id, failed: true });
    }
  };

  const newChat = () => {
    setRenamingHeader(false);
    viewSid.current = null;
    setBusy(false);
    openRequest.current += 1;
    lastVoice.current = null;
    setOpening(null);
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
    const previousDraft = draft;
    const wasActive = activeId === id;
    const wasOpening = wasActive && opening !== null;
    streams.current.forEach((entry) => {
      if (entry.convId === id) entry.controller.abort();
    });
    setDeleteId(null);
    setRows((current) => current.filter((row) => row.id !== id));
    if (wasActive) newChat();
    setPending((current) => new Set(current).add(id));
    try {
      await irisClient.deleteConversation(id);
    } catch {
      if (original) setRows((current) => [...current, original]);
      if (wasOpening) {
        void loadConversation(id);
      } else if (wasActive) {
        setActiveId(id);
        setMessages(previousMessages);
        setDraft(previousDraft);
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

  const handleAttachFiles = React.useCallback(
    (files: File[]) => {
      if (!irisClient.uploadAttachment || !media || (!media.images && !media.videos)) {
        if (attachmentNotice) setError(attachmentNotice);
        return;
      }
      const room = Math.max(0, media.maxAttachments - pendingAttachments.length);
      if (room === 0) {
        setError(`Attach at most ${media.maxAttachments} files per message.`);
        return;
      }
      const chosen = files.slice(0, room);
      if (files.length > room) {
        setError(`Attach at most ${media.maxAttachments} files per message.`);
      }
      for (const file of chosen) {
        const isVideo = file.type.startsWith("video/");
        const kind: "image" | "video" = isVideo ? "video" : "image";
        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const previewUrl = URL.createObjectURL(file);

        const maxBytes = (isVideo ? media.maxVideoMb : media.maxImageMb) * 1024 * 1024;
        if (file.size > maxBytes) {
          setPendingAttachments((cur) => [
            ...cur,
            {
              localId,
              name: file.name || "file",
              kind,
              previewUrl,
              progress: 0,
              status: "error",
              error: isVideo
                ? `Videos must be ${media.maxVideoMb} MB or smaller.`
                : `Images must be ${media.maxImageMb} MB or smaller.`,
            },
          ]);
          continue;
        }
        if (isVideo && !media.videos) {
          setPendingAttachments((cur) => [
            ...cur,
            {
              localId,
              name: file.name || "video",
              kind,
              previewUrl,
              progress: 0,
              status: "error",
              error: "Video analysis isn't available on this server.",
            },
          ]);
          continue;
        }

        setPendingAttachments((cur) => [
          ...cur,
          { localId, name: file.name || "upload", kind, previewUrl, progress: 5, status: "uploading", file },
        ]);

        void irisClient
          .uploadAttachment(file, (percent) => {
            setPendingAttachments((cur) =>
              cur.map((item) => (item.localId === localId ? { ...item, progress: percent } : item)),
            );
          })
          .then((uploaded) => {
            setPendingAttachments((cur) =>
              cur.map((item) =>
                item.localId === localId
                  ? {
                      ...item,
                      status: "ready",
                      progress: 100,
                      durationSeconds: uploaded.durationSeconds,
                      uploaded,
                    }
                  : item,
              ),
            );
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : "Upload failed.";
            setPendingAttachments((cur) =>
              cur.map((item) =>
                item.localId === localId ? { ...item, status: "error", error: msg } : item,
              ),
            );
          });
      }
    },
    [media, attachmentNotice, pendingAttachments.length],
  );

  const handleRetryAttachment = React.useCallback((localId: string) => {
    setPendingAttachments((cur) => {
      const target = cur.find((x) => x.localId === localId);
      if (!target?.file || !irisClient.uploadAttachment) return cur;
      const file = target.file;
      void irisClient
        .uploadAttachment(file, (percent) => {
          setPendingAttachments((list) =>
            list.map((item) => (item.localId === localId ? { ...item, progress: percent } : item)),
          );
        })
        .then((uploaded) => {
          setPendingAttachments((list) =>
            list.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: "ready",
                    progress: 100,
                    error: undefined,
                    durationSeconds: uploaded.durationSeconds,
                    uploaded,
                  }
                : item,
            ),
          );
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : "Upload failed.";
          setPendingAttachments((list) =>
            list.map((item) =>
              item.localId === localId ? { ...item, status: "error", error: msg } : item,
            ),
          );
        });
      return cur.map((item) =>
        item.localId === localId ? { ...item, status: "uploading", progress: 5, error: undefined } : item,
      );
    });
  }, []);

  const handleRemoveAttachment = React.useCallback((localId: string) => {
    setPendingAttachments((cur) => {
      const target = cur.find((x) => x.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return cur.filter((x) => x.localId !== localId);
    });
  }, []);

  const send = async (text: string, overrideAttachments?: IrisAttachment[], audio?: Blob) => {
    if (busy || opening) return;
    if (!overrideAttachments && pendingAttachments.some((a) => a.status === "uploading")) return;
    // A voice note travels alone: the typed draft and attachments stay in the composer.
    const keepComposer = Boolean(overrideAttachments || audio);
    const readyUploads =
      overrideAttachments ??
      (audio ? [] : pendingAttachments)
        .filter((a) => a.status === "ready" && a.uploaded)
        .map((a) => a.uploaded as IrisAttachment);
    const hasAttachments = readyUploads.length > 0;
    if (!hasAttachments && !audio) {
      const issue = validateIrisMessage(text);
      if (issue) {
        setError(t(issue === "empty" ? "iris.emptyError" : "iris.longError"));
        return;
      }
    } else if (text.trim().length > 2000) {
      setError(t("iris.longError"));
      return;
    }
    const question = cleanIrisMessage(text);
    const controller = new AbortController();
    const sid = ++nextSid.current;
    const entry = { convId: activeId, messages: beginIrisReply(messages, question, new Date(), readyUploads), controller };
    streams.current.set(sid, entry);
    viewSid.current = sid;
    /** Changes this reply's chat; the pane only redraws while that chat is on screen. */
    const push = (change: (current: IrisMessage[]) => IrisMessage[]) => {
      entry.messages = change(entry.messages);
      if (viewSid.current === sid) setMessages(entry.messages);
    };
    setMessages(entry.messages);
    if (audio) {
      lastVoice.current = audio;
      push((current) => applyIrisStatus(current, t("speechToText.analyzing")));
    }
    if (!keepComposer) {
      setDraft("");
      for (const att of pendingAttachments) URL.revokeObjectURL(att.previewUrl);
      setPendingAttachments([]);
    }
    setError(null);
    setBusy(true);
    try {
      const result = await irisClient.sendMessage({
        role,
        signal: controller.signal,
        onConversation: (id) => {
          entry.convId = id;
          if (viewSid.current === sid) setActiveId(id);
          setRows((current) =>
            current.some((row) => row.id === id)
              ? current
              : [
                  {
                    id,
                    title: irisTitle(question || "Media analysis"),
                    pinned: false,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    messageCount: 1,
                    lastMessage: question || "Media analysis",
                  },
                  ...current,
                ],
          );
        },
        message: question,
        ...(audio ? { audio } : {}),
        ...(hasAttachments ? { attachmentIds: readyUploads.map((a) => a.id) } : {}),
        ...(activeId ? { conversationId: activeId } : {}),
        onToken: (token) => push((current) => applyIrisToken(current, token)),
        onStatus: (status) => push((current) => applyIrisStatus(current, status)),
      });
      push((current) => finishIrisReply(current, result));
      if (result.conversationId && viewSid.current === sid) setActiveId(result.conversationId);
      setRows(await irisClient.listConversations());
    } catch (cause) {
      if (controller.signal.aborted) {
        push((current) =>
          current
            .filter((row) => !row.streaming || row.content)
            .map((row) =>
              row.streaming
                ? { ...row, id: `stopped-${row.createdAt ?? Date.now()}`, streaming: false }
                : row,
            ),
        );
        try {
          setRows(await irisClient.listConversations());
        } catch {
          /* Existing history remains visible. */
        }
        return;
      }
      const message = cause instanceof Error ? cause.message : "";
      if (viewSid.current === sid) {
        setError(message === "empty" || message === "tooLong" ? t("iris.error") : message || t("iris.error"));
      }
      push((current) => failIrisReply(current, t("iris.error")));
    } finally {
      streams.current.delete(sid);
      if (viewSid.current === sid) {
        viewSid.current = null;
        setBusy(false);
      }
    }
  };

  /** Asks this chat's latest question again, also in a chat reopened from history. */
  const retryLast = () => {
    const last = [...messages].reverse().find((row) => row.role === "user");
    if (!last) return;
    if (last.content !== t("speechToText.voiceNote")) void send(last.content, last.attachments ?? []);
    else if (lastVoice.current) sendVoiceNote(lastVoice.current);
    else setError(t("speechToText.recordAgain"));
  };

  const sendVoiceNote = (audio: Blob) => void send(t("speechToText.voiceNote"), undefined, audio);

  const handleTranscript = React.useCallback((text: string) => {
    setDraft((current) => (current.trim() ? `${current.trim()} ${text}` : text));
  }, []);

  const sidebar = (
    <ConversationList
      rows={rows}
      activeId={activeId}
      busy={pending.size > 0}
      pending={pending}
      onSelect={(id) => void loadConversation(id)}
      onDelete={setDeleteId}
      onUpdate={(id, patch) => void updateChat(id, patch)}
      onNew={newChat}
      loading={historyLoading}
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

  const active = rows.find((row) => row.id === activeId);
  const locked = busy || pending.size > 0;
  /** Saves this chat as a Markdown file; nothing is sent anywhere. */
  const exportChat = () => {
    const lines = [`# ${active?.title ?? "Istiak AI chat"}`, ""];
    for (const row of messages) {
      if (!row.content || row.streaming) continue;
      const when = row.createdAt ? ` (${new Date(row.createdAt).toLocaleString()})` : "";
      lines.push(`**${row.role === "user" ? "You" : "Istiak AI"}**${when}`, "", row.content, "");
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(active?.title ?? "istiak-ai-chat").replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60) || "istiak-ai-chat"}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const body = (
    <ChatBody
      key={activeId ?? "new"}
      role={role}
      firstName={user?.fullName.split(/\s+/)[0] ?? "there"}
      messages={messages}
      busy={busy}
      locked={locked}
      listening={listening}
      draft={draft}
      inputId={inputId}
      onDraftChange={setDraft}
      onSend={send}
      onTranscript={handleTranscript}
      onVoiceNote={sendVoiceNote}
      onListeningChange={setListening}
      onStop={() => {
        const sid = viewSid.current;
        if (sid !== null) streams.current.get(sid)?.controller.abort();
      }}
      capabilities={media}
      attachmentNotice={attachmentNotice}
      pendingAttachments={pendingAttachments}
      onAttachFiles={handleAttachFiles}
      onRemoveAttachment={handleRemoveAttachment}
      onRetryAttachment={handleRetryAttachment}
      onRetryLast={retryLast}
    />
  );
  return (
    <div
      className={cn(
        "ic",
        compact
          ? "ic-glass relative flex h-[min(600px,calc(100dvh-140px))] w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-[20px] shadow-2xl"
          : "relative flex h-full min-h-0 gap-4",
        className,
      )}
    >
      {confirmation}
      {error && (
        <div
          role="alert"
          className="ic-glass absolute inset-x-3 top-3 z-50 mx-auto flex max-w-[800px] items-center gap-3 rounded-2xl border-[#f87171]/40 p-3 text-sm text-[#fca5a5]"
        >
          <Icon name="alert" size={18} className="shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)} className="ic-ibtn ic-ibtn-sm">
            <Icon name="close" size={14} stroke={2} />
          </button>
        </div>
      )}
      {!compact && (
        <>
          <div className="hidden w-[296px] shrink-0 xl:block">{sidebar}</div>
          <Dialog open={drawer} onOpenChange={setDrawer}>
            <DialogContent
              title="Chats"
              onEscapeKeyDown={(event) => {
                if (
                  event.target instanceof HTMLInputElement &&
                  event.target.getAttribute("aria-label") === "Chat title"
                )
                  event.preventDefault();
              }}
              className="inset-y-0 left-0 top-0 h-dvh w-[min(320px,90vw)] max-h-dvh translate-x-0 translate-y-0 rounded-l-none p-3 animate-[iris-drawer_180ms_ease-out]"
            >
              {sidebar}
            </DialogContent>
          </Dialog>
        </>
      )}
      <section
        aria-label="Istiak AI chat"
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
          !compact && "ic-glass rounded-[20px]",
        )}
      >
        <header className="flex shrink-0 items-center gap-3.5 border-b border-[#b9ddf7]/[0.08] px-4 py-4 sm:px-6">
          {!compact && (
            <span className="xl:hidden">
              <button
                type="button"
                onClick={() => setDrawer(true)}
                aria-label="Chats"
                title="Chats"
                className="ic-ibtn"
              >
                <Icon name="menu" size={20} />
              </button>
            </span>
          )}
          <Orb size={40} breathe ready status={media?.aiStatus ?? "green"} />
          <div className="flex min-w-0 flex-1 flex-col">
            {renamingHeader && active ? (
              <RenameInput
                key={active.id}
                title={active.title}
                onCancel={() => setRenamingHeader(false)}
                onSave={(title) => {
                  setRenamingHeader(false);
                  void updateChat(active.id, { title });
                }}
              />
            ) : (
              <>
                <span className="truncate text-base font-semibold text-[#eaf1fb]">{active?.title ?? "New chat"}</span>
                <span className="text-[12.5px] text-[#8ba0c2]">Istiak AI · Your workspace assistant</span>
              </>
            )}
          </div>
          {active && !compact && (
            <>
              <button
                type="button"
                disabled={locked}
                onClick={() => setRenamingHeader(true)}
                aria-label="Rename chat"
                title="Rename chat"
                className="ic-ibtn"
              >
                <Icon name="rename" size={18} />
              </button>
              <button
                type="button"
                disabled={messages.length === 0}
                onClick={exportChat}
                aria-label="Export chat"
                title="Export chat"
                className="ic-ibtn"
              >
                <Icon name="export" size={18} />
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => setDeleteId(active.id)}
                aria-label="Delete chat"
                title="Delete chat"
                className="ic-ibtn hover:!text-[#fca5a5]"
              >
                <Icon name="trash" size={18} />
              </button>
            </>
          )}
          {compact && (
            <Link
              href={fullHref}
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-lg p-2 text-xs text-[#7fc0ee]"
              aria-label="Open full page"
            >
              <Icon name="export" size={14} />
              <span>Open full page</span>
            </Link>
          )}
          {compact && onClose && (
            <button type="button" onClick={onClose} aria-label="Close Istiak AI" className="ic-ibtn">
              <Icon name="close" size={18} stroke={2} />
            </button>
          )}
        </header>
        {opening ? (
          <ThreadState
            failed={opening.failed}
            onRetry={() => void loadConversation(opening.id)}
            onNew={newChat}
          />
        ) : (
          <PaneBoundary
            key={`${activeId ?? "new"}-${paneAttempt}`}
            onRetry={() => {
              if (activeId) void loadConversation(activeId);
              else setPaneAttempt((count) => count + 1);
            }}
            onNew={newChat}
          >
            {body}
          </PaneBoundary>
        )}
      </section>
    </div>
  );
}
