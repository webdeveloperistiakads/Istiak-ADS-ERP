"use client";

import * as React from "react";
import { MoreHorizontal, Pencil, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { groupChats } from "@/lib/iris/history";
import type { IrisConversationSummary } from "@/lib/iris/types";

export function RenameInput({
  title,
  onSave,
  onCancel,
}: {
  title: string;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = React.useState(title);
  const valid = value.trim().length > 0 && value.trim().length <= 80;
  return (
    <form
      className="min-w-0 flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSave(value.trim());
      }}
    >
      <input
        autoFocus
        aria-label="Chat title"
        aria-invalid={!valid}
        value={value}
        maxLength={80}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        className="h-9 w-full min-w-0 rounded-lg border border-sky/50 bg-navy px-2 text-sm text-white outline-none focus:ring-2 focus:ring-sky/30"
      />
      <span className="block text-[10px] text-muted">
        {valid ? "Enter to save · Esc to cancel" : "Enter a title (1–80 characters)"}
      </span>
    </form>
  );
}

export function ConversationList({
  rows,
  activeId,
  busy,
  pending,
  onSelect,
  onDelete,
  onUpdate,
  onNew,
}: {
  rows: IrisConversationSummary[];
  activeId: string | null;
  busy: boolean;
  pending: Set<string>;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, patch: { title?: string; pinned?: boolean }) => void;
  onNew: () => void;
}) {
  const renameRequested = React.useRef(false);
  const [search, setSearch] = React.useState("");
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const groups = groupChats(rows, search);
  return (
    <aside
      aria-label="Past chats"
      className="glass flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[18px] border border-line-soft"
    >
      <div className="space-y-3 border-b border-line-soft p-3">
        <button
          type="button"
          onClick={onNew}
          disabled={busy}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-button border border-sky/30 bg-sky-soft text-sm font-semibold text-white hover:bg-sky/25 disabled:opacity-50"
        >
          <Plus className="size-4" />
          New chat
        </button>
        <label className="flex items-center gap-2 rounded-button border border-white/10 bg-white/5 px-3">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            aria-label="Search chats"
            placeholder="Search chats"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full min-w-0 bg-transparent text-sm text-white outline-none placeholder:text-muted"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.length === 0 && (
          <p className="px-3 py-6 text-xs text-muted">
            {search ? "No matching chats" : "Your chats will appear here."}
          </p>
        )}
        {groups.map(([name, chats]) => (
          <section key={name} aria-label={name}>
            <h2 className="px-3 pb-2 pt-5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {name}
            </h2>
            {chats.map((row) => (
              <div
                key={row.id}
                className={cn(
                  "group relative mb-1 flex min-h-11 items-center rounded-xl border px-2",
                  activeId === row.id ? "border-sky/30 bg-sky-soft" : "border-transparent hover:bg-white/5",
                )}
              >
                {renaming === row.id ? (
                  <RenameInput
                    title={row.title}
                    onCancel={() => setRenaming(null)}
                    onSave={(title) => {
                      setRenaming(null);
                      onUpdate(row.id, { title });
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSelect(row.id)}
                    aria-current={activeId === row.id ? "page" : undefined}
                    className="flex min-w-0 flex-1 items-center gap-2 py-3 text-left text-[13px] text-white"
                  >
                    {row.pinned && <Pin className="size-3 shrink-0 text-sky-text" aria-label="Pinned" />}
                    <span className="truncate">{row.title}</span>
                  </button>
                )}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={pending.has(row.id) || busy}
                      aria-label={`Chat options: ${row.title}`}
                      className="ml-1 shrink-0 rounded-lg p-2 text-muted hover:bg-white/10 hover:text-white focus:opacity-100 data-[state=open]:opacity-100 md:[@media(hover:hover)]:opacity-0 md:[@media(hover:hover)]:group-hover:opacity-100"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    onCloseAutoFocus={(event) => {
                      if (renameRequested.current) {
                        event.preventDefault();
                        renameRequested.current = false;
                      }
                    }}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        renameRequested.current = true;
                        setRenaming(row.id);
                      }}
                    >
                      <Pencil />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onUpdate(row.id, { pinned: !row.pinned })}>
                      {row.pinned ? <PinOff /> : <Pin />}
                      {row.pinned ? "Unpin chat" : "Pin chat"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-danger-text" onSelect={() => onDelete(row.id)}>
                      <Trash2 />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}
