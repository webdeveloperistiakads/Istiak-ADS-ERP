import type { DateString, TimeString } from "@/types";

const MINUS = "−"; // true minus sign, as in the design

// Bangladeshi digit grouping: 8,46,000
const bdt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function formatNumber(value: number): string {
  return (value < 0 ? MINUS : "") + bdt.format(Math.abs(value));
}

/** "+1,800" / "−500" / "0". */
export function formatSigned(value: number): string {
  if (value === 0) return "0";
  return (value > 0 ? "+" : MINUS) + bdt.format(Math.abs(value));
}

export function formatBdt(value: number, signed = false): string {
  return `${signed ? formatSigned(value) : formatNumber(value)} BDT`;
}

/** "10:00" → "10:00 AM", "19:00" → "7:00 PM", ISO datetime → "Today, 10:07 AM". */
export function formatTime(time: TimeString | string): string {
  if (!time) return "\u2014";
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    const [hours, minutes] = time.split(":").map(Number);
    const period = hours >= 12 ? "PM" : "AM";
    return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${period}`;
  }
  if (time.includes("T") || !isNaN(Date.parse(time))) {
    const punch = formatPunchTime(time);
    if (punch !== "—") return punch;
  }
  return "\u2014";
}

const dhakaDateOnly = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dhakaTimeOnly = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Dhaka",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** Formats punch datetimes into "Today, 10:07 AM", "Yesterday, 6:30 PM", or "24 Nov, 10:07 AM". */
export function formatPunchTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";

  const now = new Date();
  const todayDhaka = dhakaDateOnly.format(now);
  const targetDhaka = dhakaDateOnly.format(date);
  const timePart = dhakaTimeOnly.format(date).replace(/\s+/g, " ");

  if (targetDhaka === todayDhaka) {
    return `Today, ${timePart}`;
  }

  const yesterdayDhaka = addDays(todayDhaka as DateString, -1);
  if (targetDhaka === yesterdayDhaka) {
    return `Yesterday, ${timePart}`;
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
  }).formatToParts(date);
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = (parts.find((p) => p.type === "month")?.value ?? "").replace(/^Sept$/, "Sep");
  return `${day} ${month}, ${timePart}`;
}

/** 398 → "6h 38m", 42 → "42m". */
export function formatDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m`;
}

/** Date-only strings are calendar dates: parse as local, never via UTC. */
export function parseDate(date: DateString): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function toDateString(date: Date): DateString {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** "2026-11-10", 3 → "2026-11-13". Negative `days` go back. */
export function addDays(date: DateString, days: number): DateString {
  const value = parseDate(date);
  value.setDate(value.getDate() + days);
  return toDateString(value);
}

const shortDate = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "Tue, 10 Nov 2026". */
export function formatDate(date: Date | DateString): string {
  const parts = shortDate.formatToParts(typeof date === "string" ? parseDate(date) : date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")}`;
}

/** "Mon 9 Nov", through the shared Dhaka display formatter. */
export function formatShortDate(date: Date | DateString): string {
  return formatDisplayDate(date, "weekday");
}

/** "12 Nov". */
export function formatDayMonth(date: Date | DateString): string {
  return formatDisplayDate(date);
}

/** Compact PDF-style labels, with timestamps interpreted in Asia/Dhaka. */
export function formatDisplayDate(
  value: Date | string,
  style: "day" | "weekday" | "timestamp" = "day",
): string {
  const date =
    value instanceof Date
      ? value
      : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00+06:00` : value);
  if (!Number.isFinite(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) =>
    (parts.find((part) => part.type === type)?.value ?? "").replace(/^Sept$/, "Sep");
  const day = `${get("day")} ${get("month")}`;
  if (style === "weekday") return `${get("weekday")} ${day}`;
  if (style === "timestamp") {
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Dhaka",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .format(date)
      .replace(/\s+/g, " ");
    return `${day} · ${time}`;
  }
  return day;
}

/** "Rahim Uddin" → "RU". */
export function initials(fullName: string): string {
  const words = fullName.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
