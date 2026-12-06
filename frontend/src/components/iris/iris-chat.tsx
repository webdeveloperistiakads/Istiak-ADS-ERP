"use client";

import { Maximize2, Trash2, X } from "lucide-react";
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
import { BrandName } from "./brand-name";
import { IrisAvatar } from "./iris-avatar";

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
  const abortRef = React.useRef<AbortController | null>(null);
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
      .catch(() => setRows([]));
    void irisClient
      .getCapabilities?.()
      .then(setCapabilities)
      .catch(() => setCapabilities("unknown"));
  }, []);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  const lastVoice = React.useRef<Blob | null>(null);

  const loadConversation = async (id: string) => {
    if (busy) return;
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
    if (busy) return;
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
    abortRef.current = controller;
    setMessages((current) => beginIrisReply(current, question, new Date(), readyUploads));
    if (audio) {
      lastVoice.current = audio;
      setMessages((current) => applyIrisStatus(current, t("speechToText.analyzing")));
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
          setActiveId(id);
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
        onToken: (token) => setMessages((current) => applyIrisToken(current, token)),
        onStatus: (status) => setMessages((current) => applyIrisStatus(current, status)),
      });
      setMessages((current) => finishIrisReply(current, result));
      if (result.conversationId) setActiveId(result.conversationId);
      setRows(await irisClient.listConversations());
    } catch (cause) {
      if (controller.signal.aborted) {
        setMessages((current) =>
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
      setError(message === "empty" || message === "tooLong" ? t("iris.error") : message || t("iris.error"));
      setMessages((current) => failIrisReply(current, t("iris.error")));
    } finally {
      setBusy(false);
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
      busy={busy || pending.size > 0}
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

  const active = rows.find((row) => row.id === activeId);
  const locked = busy || pending.size > 0;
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
      onStop={() => abortRef.current?.abort()}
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
        compact
          ? "glass-strong relative flex h-[min(600px,calc(100dvh-140px))] w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-[20px] border border-white/20 shadow-2xl"
          : "relative flex h-full min-h-0 gap-4",
        className,
      )}
    >
      {confirmation}
      {error && (
        <div
          role="alert"
          className="absolute inset-x-3 top-3 z-50 flex items-center justify-between gap-3 rounded-xl border border-danger/40 bg-navy p-3 text-sm text-danger-text shadow-xl"
        >
          {error}
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)}>
            <X className="size-4" />
          </button>
        </div>
      )}
      {!compact && (
        <>
          <div className="hidden w-64 shrink-0 md:block">{sidebar}</div>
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
          !compact && "glass-strong rounded-[18px] border border-line-soft",
        )}
      >
        <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-line-soft px-3 py-3 sm:px-5">
          {!compact && (
            <button
              type="button"
              onClick={() => setDrawer(true)}
              className="rounded-lg border border-white/15 px-2.5 py-2 text-xs text-white md:hidden"
            >
              Chats
            </button>
          )}
          <IrisAvatar size="sm" />
          <div className="min-w-0 flex-1">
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
                <button
                  type="button"
                  disabled={!active || locked}
                  onClick={() => setRenamingHeader(true)}
                  title={active ? "Rename chat" : undefined}
                  className="block max-w-full truncate text-left text-sm font-semibold text-white"
                >
                  {active?.title ?? "New chat"}
                </button>
                <p className="mt-0.5 text-[10px] text-muted">
                  <BrandName className="text-[1.25em]" /> · Your workspace assistant
                </p>
              </>
            )}
          </div>
          {active && !compact && (
            <button
              type="button"
              disabled={locked}
              onClick={() => setDeleteId(active.id)}
              aria-label="Delete chat"
              className="rounded-lg p-2 text-muted hover:bg-danger/20 hover:text-danger-text disabled:opacity-40"
            >
              <Trash2 className="size-4" />
            </button>
          )}
          {compact && (
            <Link
              href={fullHref}
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-lg p-2 text-xs text-sky-text"
              aria-label="Open full page"
            >
              <Maximize2 className="size-3.5" />
              <span>Open full page</span>
            </Link>
          )}
          {compact && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Istiak AI"
              className="rounded-lg p-2 text-muted"
            >
              <X className="size-4" />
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
