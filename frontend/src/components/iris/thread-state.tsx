"use client";

import * as React from "react";

interface Actions {
  onRetry: () => void;
  onNew: () => void;
}

/** What the chat pane shows while a saved chat loads, or after it could not be shown. */
export function ThreadState({ failed, onRetry, onNew }: Actions & { failed: boolean }) {
  if (!failed) {
    return (
      <div role="status" className="flex flex-1 items-center justify-center p-6 text-sm text-muted">
        Loading chat…
      </div>
    );
  }
  return (
    <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-sm text-white">This chat couldn&apos;t be loaded. Your saved chats are safe.</p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onRetry}
          className="rounded-button border border-sky/30 bg-sky-soft px-4 py-2 text-sm text-white hover:bg-sky/25"
        >
          Retry
        </button>
        <button
          type="button"
          onClick={onNew}
          className="rounded-button border border-white/15 px-4 py-2 text-sm text-white"
        >
          Start a new chat
        </button>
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
