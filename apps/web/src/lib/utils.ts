import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function toDateTimeLocalValue(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const localTime = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localTime.toISOString().slice(0, 16);
}

export function fromDateTimeLocalValue(value: string, originalValue?: string | null): string {
  if (originalValue && toDateTimeLocalValue(originalValue) === value) return originalValue;
  return new Date(value).toISOString();
}

export function formatDate(value: string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(undefined, options ?? {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

/**
 * The compact date that sits inside a Broadsheet byline: "Nov. 30, 2026".
 * The paper is English, so the format is pinned instead of following the
 * device locale, which would otherwise drift on Android. ICU has dropped the
 * period from short months, so the NYT abbreviations are restored by hand.
 */
const BYLINE_MONTHS: Record<string, string> = {
  Jan: "Jan.", Feb: "Feb.", Mar: "Mar.", Apr: "Apr.", May: "May", Jun: "Jun.",
  Jul: "Jul.", Aug: "Aug.", Sep: "Sept.", Oct: "Oct.", Nov: "Nov.", Dec: "Dec.",
};

export function formatBylineDate(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" })
    .formatToParts(date)
    .map(part => part.type === "month" ? BYLINE_MONTHS[part.value] ?? part.value : part.value)
    .join("");
}

/** The dateline spelling: "Monday, November 30, 2026", on the WIB calendar. */
export function formatEditionDate(value: string | Date) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "Asia/Jakarta" }).format(value instanceof Date ? value : new Date(value));
}

/** Format a WIB calendar date (`YYYY-MM-DD`) without shifting it into the browser's timezone. */
export function formatCalendarDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export function formatSubtitleTime(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map(value => String(value).padStart(2, "0")).join(":");
}

export function formatSubtitleRange(startMs: number, endMs: number) {
  return `${formatSubtitleTime(startMs)}–${formatSubtitleTime(endMs)}`;
}

/**
 * Accepts a subtitle clock value: `SS`, `MM:SS`, or `HH:MM:SS`, with an
 * optional `.mmm` (or SRT's `,mmm`) fraction. Returns milliseconds.
 */
export function parseSubtitleTimecode(value: string | null | undefined): number | null {
  const trimmed = value?.trim().replace(",", ".");
  if (!trimmed) return null;

  const parts = trimmed.split(":");
  if (parts.length > 3) return null;
  const secondsPart = parts.pop()!;
  if (!/^\d+(?:\.\d{1,3})?$/.test(secondsPart)) return null;

  let hours = 0;
  let minutes = 0;
  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[0]!) || !/^\d{1,2}$/.test(parts[1]!)) return null;
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    if (minutes > 59) return null;
  } else if (parts.length === 1) {
    if (!/^\d+$/.test(parts[0]!)) return null;
    minutes = Number(parts[0]);
  }

  const seconds = Number(secondsPart);
  if (!Number.isFinite(seconds) || (parts.length > 0 && seconds >= 60)) return null;
  const total = ((hours * 3_600) + (minutes * 60) + seconds) * 1_000;
  return Number.isFinite(total) ? Math.round(total) : null;
}

/** Formats stored milliseconds as `HH:MM:SS.mmm`, omitting a zero fraction. */
export function formatSubtitleTimecode(milliseconds: number): string {
  const safe = Math.max(0, Math.round(milliseconds));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const millis = safe % 1_000;
  const clock = [hours, minutes, seconds].map(value => String(value).padStart(2, "0")).join(":");
  return millis === 0 ? clock : `${clock}.${String(millis).padStart(3, "0")}`;
}

/** The WIB calendar date as `YYYY-MM-DD`, matching the API's activity calendar. */
export function todayInAppTimeZone(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1_000).toISOString().slice(0, 10);
}

export function formatSavedAtTitle(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(value));
}

export function formatSavedAt(value: string, now: number | Date = Date.now()) {
  const date = new Date(value);
  const current = now instanceof Date ? now : new Date(now);
  const diffMs = current.getTime() - date.getTime();
  if (Number.isNaN(date.getTime()) || diffMs < 0) return "Saved just now";
  if (diffMs < 60_000) return "Saved just now";
  if (diffMs < 3_600_000) {
    const minutes = Math.floor(diffMs / 60_000);
    return `Saved ${minutes} min ago`;
  }
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(date);
  const startOfToday = new Date(current);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfDate = new Date(date);
  startOfDate.setHours(0, 0, 0, 0);
  const dayMs = 86_400_000;
  const dayDiff = Math.round((startOfToday.getTime() - startOfDate.getTime()) / dayMs);
  if (dayDiff <= 0) return `Saved today at ${time}`;
  if (dayDiff === 1) return `Saved yesterday at ${time}`;
  const sameYear = date.getFullYear() === current.getFullYear();
  const day = new Intl.DateTimeFormat(undefined, sameYear
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" }).format(date);
  return `Saved ${day} at ${time}`;
}
