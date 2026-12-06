import * as React from "react";
import { cn } from "@/lib/utils";

/** The design's line icons (24px grid, 1.6 stroke). */
const PATHS = {
  chat: <path d="M5 6.5A2.5 2.5 0 017.5 4h9A2.5 2.5 0 0119 6.5v7a2.5 2.5 0 01-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 015 13.5z" />,
  task: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M8.5 12.2l2.4 2.4 4.8-5.2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M20.5 16l-5-5-8.5 8.5" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3.5" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3" />
    </>
  ),
  star: <path d="M12 4.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 16.3l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7z" />,
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3.5h7l4.5 4.5v12.5H7z" />
      <path d="M14 3.5V8h4.5M9.5 12.5h6M9.5 16h6" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 7.5A2.5 2.5 0 016.5 5H17v3" />
      <rect x="4" y="8" width="16" height="11" rx="2.5" />
      <circle cx="16" cy="13.5" r="1.2" />
    </>
  ),
  sparkle: (
    <>
      <path d="M12 3.5l1.7 4.6 4.8 1.7-4.8 1.7L12 16.1l-1.7-4.6-4.8-1.7 4.8-1.7z" />
      <path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  rename: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  pin: (
    <>
      <path d="M9 4h6l-1 5 3 3H7l3-3z" />
      <path d="M12 12v8" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  export: (
    <>
      <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" />
      <path d="M5 13v6h14v-6" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" />
    </>
  ),
  regenerate: (
    <>
      <path d="M19.5 12a7.5 7.5 0 11-2.2-5.3" />
      <path d="M19.5 4.5v4h-4" />
    </>
  ),
  thumbUp: <path d="M7.5 10.5V20H5V10.5zM7.5 10.5L11 4c1.6 0 2.5 1 2.2 2.6l-.6 3h5.2a2 2 0 012 2.4l-1.3 6.2a2.2 2.2 0 01-2.2 1.8H7.5" />,
  thumbDown: <path d="M16.5 13.5V4H19v9.5zM16.5 13.5L13 20c-1.6 0-2.5-1-2.2-2.6l.6-3H6.2a2 2 0 01-2-2.4l1.3-6.2A2.2 2.2 0 017.7 4h8.8" />,
  attach: <path d="M20 11.5l-7.8 7.8a5 5 0 01-7.1-7.1l8.1-8.1a3.3 3.3 0 014.7 4.7l-8 8a1.7 1.7 0 01-2.4-2.4l7.3-7.3" />,
  send: <path d="M12 19V5.5M6 11l6-6 6 6" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  arrowDown: <path d="M12 5v14M6 13l6 6 6-6" />,
  list: <path d="M5 7h14M5 12h14M5 17h14" />,
  timer: (
    <>
      <circle cx="12" cy="13" r="7" />
      <path d="M12 9.5V13l2.5 1.5M9.5 3.5h5" />
    </>
  ),
  pause: (
    <>
      <rect x="7" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5M12 16v.1" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  upload: (
    <>
      <path d="M12 16V5M7.5 9.5L12 5l4.5 4.5" />
      <path d="M5 15v4h14v-4" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 18,
  stroke = 1.6,
  className,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}

/** The Istiak AI orb. 40px in the header, 32px beside answers, ~72px on the empty state. */
export function Orb({
  size = 32,
  breathe = false,
  thinking = false,
  ready = false,
  status = "green",
  className,
}: {
  size?: number;
  breathe?: boolean;
  thinking?: boolean;
  ready?: boolean;
  /** The dot colour: green main model, amber backup, red nothing reachable. */
  status?: "green" | "amber" | "red";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("ic-orb", breathe && "ic-breathe", thinking && "ic-thinking", className)}
      style={{ width: size, height: size }}
    >
      {(breathe || thinking) && <span className="ic-ring" />}
      <Icon name="sparkle" size={Math.round(size * 0.44)} stroke={1.7} />
      {ready && <span className={cn("ic-ready-dot", status !== "green" && `ic-dot-${status}`)} data-status={status} />}
    </span>
  );
}

const TOPICS: [RegExp, IconName][] = [
  [/attend|late|check-?in|হাজিরা|উপস্থিত|লেট/i, "clock"],
  [/screenshot|image|photo|ছবি/i, "image"],
  [/voice|audio|ভয়েস/i, "mic"],
  [/kpi|point|পয়েন্ট/i, "star"],
  [/leave|ছুটি|holiday/i, "calendar"],
  [/report|summary|document|রিপোর্ট/i, "doc"],
  [/payroll|salary|বেতন|pay\b/i, "wallet"],
];

/** The history icon: the task icon once a task was created in the chat, a speech bubble by default. */
export function topicIcon(text: string, taskCreated = false): IconName {
  if (taskCreated) return "task";
  for (const [pattern, icon] of TOPICS) if (pattern.test(text)) return icon;
  return "chat";
}
