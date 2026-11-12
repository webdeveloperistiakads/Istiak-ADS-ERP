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

/** "10:00" → "10:00 AM", "19:00" → "7:00 PM". */
export function formatTime(time: TimeString): string {
  const [hours, minutes] = time.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${period}`;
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

function dateParts(date: Date | DateString) {
  const parts = shortDate.formatToParts(typeof date === "string" ? parseDate(date) : date);
  // Some browsers shorten September to "Sept" in en-GB; the design uses "Sep".
  return (type: string) =>
    (parts.find((part) => part.type === type)?.value ?? "").replace(/^Sept$/, "Sep");
}

/** "Thu 12 Nov". */
export function formatShortDate(date: Date | DateString): string {
  const get = dateParts(date);
  return `${get("weekday")} ${get("day")} ${get("month")}`;
}

/** "12 Nov". */
export function formatDayMonth(date: Date | DateString): string {
  const get = dateParts(date);
  return `${get("day")} ${get("month")}`;
}

/** "Rahim Uddin" → "RU". */
export function initials(fullName: string): string {
  const words = fullName.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
