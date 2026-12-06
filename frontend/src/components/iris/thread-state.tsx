"use client";

import * as React from "react";
import { Icon } from "./ic-icons";
import "./istiak-chat.css";

interface Actions {
  onRetry: () => void;
  onNew: () => void;
}

/** What the chat pane shows while a saved chat loads, or after it could not be shown. */
export function ThreadState({ failed, onRetry, onNew }: Actions & { failed: boolean }) {
  if (!failed) {
    return (
      <div role="status" className="ic flex flex-1 flex-col gap-6 overflow-hidden px-6 pt-7">
        <span className="sr-only">Loading chat…</span>
        <div className="mx-auto flex w-full max-w-[800px] flex-col gap-6" aria-hidden="true">
          <div className="ic-skel ml-auto h-11 w-1/2 !rounded-[18px_18px_6px_18px]" />
          <div className="flex gap-3.5">
            <div className="ic-skel size-8 shrink-0 !rounded-full" />
            <div className="flex flex-1 flex-col gap-2.5">
              <div className="ic-skel h-4 w-11/12" />
              <div className="ic-skel h-4 w-3/4" />
              <div className="ic-skel h-4 w-2/3" />
            </div>
          </div>
          <div className="ic-skel ml-auto h-11 w-2/5 !rounded-[18px_18px_6px_18px]" />
        </div>
      </div>
    );
  }
  return (
    <div role="alert" className="ic flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="ic-glass-soft flex max-w-md flex-col items-center gap-4 rounded-[18px] px-6 py-5">
        <span className="text-[#fca5a5]">
          <Icon name="alert" size={26} />
        </span>
        <p className="text-sm text-[#eaf1fb]">This chat couldn&apos;t be loaded. Your saved chats are safe.</p>
        <div className="flex gap-3">
          <button type="button" onClick={onRetry} className="ic-btn ic-btn-primary">
            Retry
          </button>
          <button type="button" onClick={onNew} className="ic-btn ic-btn-secondary">
            Start a new chat
          </button>
        </div>
      </div>
    </div>
  );
}

/** Keeps a rendering error inside the chat pane, so the sidebar and the page stay usable. */
export class PaneBoundary extends React.Component<
  Actions & { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <ThreadState failed onRetry={this.props.onRetry} onNew={this.props.onNew} />;
  }
}
