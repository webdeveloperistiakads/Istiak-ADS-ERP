"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Icon, topicIcon } from "./ic-icons";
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
        className="ic-well h-9 w-full min-w-0 rounded-lg px-2 text-sm text-[#eaf1fb] outline-none focus:border-[#007bff]"
      />
      <span className="block text-[10px] text-[#8ba0c2]">
        {valid ? "Enter to save · Esc to cancel" : "Enter a title (1–80 characters)"}
      </span>
    </form>
  );
}

/** 11:38 today, "Fri" within a week, "Nov 21" before that. */
export function historyTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date >= startOfToday) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  const week = new Date(startOfToday);
  week.setDate(week.getDate() - 6);
  if (date >= week) return date.toLocaleDateString("en-US", { weekday: "short" });
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Brand-blue "New chat" button: shine, hover lift, a bounce that restarts on every click and a ripple. */
export function NewChatButton({ onNew, disabled }: { onNew: () => void; disabled?: boolean }) {
  const ref = React.useRef<HTMLButtonElement>(null);
  function celebrate(event: React.MouseEvent<HTMLButtonElement>) {
    const el = ref.current;
    if (el && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      const box = el.getBoundingClientRect();
      // Keyboard clicks have no pointer position: ripple from the centre.
      const keyboard = event.detail === 0;
      const x = keyboard ? box.width / 2 : event.clientX - box.left;
      const y = keyboard ? box.height / 2 : event.clientY - box.top;
      const ripple = document.createElement("span");
      ripple.className = "ic-ripple";
      ripple.style.left = `${x}px`;
      ripple.style.top = `${y}px`;
      ripple.addEventListener("animationend", () => ripple.remove());
      el.appendChild(ripple);
      // Remove, force a reflow, re-add: the animations restart even on rapid repeated clicks.
      el.classList.remove("ic-bounce");
      void el.offsetWidth;
      el.classList.add("ic-bounce");
    }
    onNew();
  }
  return (
    <button
      ref={ref}
      type="button"
      onClick={celebrate}
      disabled={disabled}
      className="ic-newchat"
    >
      <span className="ic-nc-plus" aria-hidden="true">
        <Icon name="plus" size={16} stroke={2} />
      </span>
      New chat
    </button>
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
  loading = false,
}: {
  rows: IrisConversationSummary[];
  activeId: string | null;
  busy: boolean;
  pending: Set<string>;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, patch: { title?: string; pinned?: boolean }) => void;
  onNew: () => void;
  loading?: boolean;
}) {
  const [search, setSearch] = React.useState("");
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const groups = groupChats(rows, search);
  return (
    <aside
      aria-label="Past chats"
      className="ic ic-glass flex h-full w-full min-w-0 flex-col gap-3.5 overflow-hidden rounded-[20px] px-3 py-4"
    >
      <NewChatButton onNew={onNew} disabled={busy} />
      <label className="ic-well flex h-10 items-center gap-2.5 rounded-[10px] px-3 text-[#8ba0c2] focus-within:border-[#007bff]">
        <Icon name="search" size={16} />
        <input
          aria-label="Search chats"
          placeholder="Search chats"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-[#eaf1fb] outline-none placeholder:text-[#8ba0c2]"
        />
      </label>
      <div className="nice-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain">
        {loading && rows.length === 0 && (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((n) => (
              <div key={n} className="ic-skel h-10" />
            ))}
          </div>
        )}
        {!loading && groups.length === 0 && (
          <p className="px-2.5 py-4 text-xs text-[#8ba0c2]">
            {search ? "No matching chats" : "Your chats will appear here."}
          </p>
        )}
        {groups.map(([name, chats]) => (
          <section key={name} aria-label={name} className="flex flex-col gap-0.5">
            <h2 className="ic-label px-2.5 pb-1.5">{name}</h2>
            {chats.map((row) => {
              const active = activeId === row.id;
              const locked = pending.has(row.id) || busy;
              return renaming === row.id ? (
                <div key={row.id} className="ic-hist-item ic-hist-active h-auto min-h-10 py-1.5">
                  <RenameInput
                    title={row.title}
                    onCancel={() => setRenaming(null)}
                    onSave={(title) => {
                      setRenaming(null);
                      onUpdate(row.id, { title });
                    }}
                  />
                </div>
              ) : (
                <div key={row.id} className={cn("ic-hist-item", active && "ic-hist-active")}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSelect(row.id)}
                    aria-current={active ? "page" : undefined}
                    className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left"
                  >
                    <Icon
                      name={topicIcon(row.title, row.taskCreated)}
                      size={16}
                      className="shrink-0"
                    />
                    <span className="t">{row.title}</span>
                    <span className="tm" aria-hidden="true">{historyTime(row.updatedAt)}</span>
                  </button>
                  <span className="acts">
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={`Rename chat: ${row.title}`}
                      title="Rename"
                      onClick={() => setRenaming(row.id)}
                      className="ic-ibtn ic-ibtn-sm"
                    >
                      <Icon name="rename" size={15} />
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={`${row.pinned ? "Unpin" : "Pin"} chat: ${row.title}`}
                      aria-pressed={Boolean(row.pinned)}
                      title={row.pinned ? "Unpin" : "Pin"}
                      onClick={() => onUpdate(row.id, { pinned: !row.pinned })}
                      className="ic-ibtn ic-ibtn-sm"
                    >
                      <Icon name="pin" size={15} />
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={`Delete chat: ${row.title}`}
                      title="Delete"
                      onClick={() => onDelete(row.id)}
                      className="ic-ibtn ic-ibtn-sm hover:!text-[#fca5a5]"
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </span>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </aside>
  );
}
