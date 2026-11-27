import { useAuth } from "@/auth/AuthProvider";
import {
  addDateDays,
  dateKey,
  resolveTimeZone,
  zonedInputToDate,
  zonedParts,
} from "@shared/calendarTime.js";

// Dates follow the member's Optimus time zone (Settings on the web), like the
// web app does, falling back to the phone's zone. Day keys are "YYYY-MM-DD"
// wall dates in that zone.

export { addDateDays, dateKey, zonedInputToDate };

function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export function useTimeZone(): string {
  const { user } = useAuth();
  return resolveTimeZone(user?.timezone, resolveTimeZone(deviceTimeZone()));
}

export function todayKey(timeZone: string, now = new Date()) {
  return dateKey(now, timeZone);
}

// The instants a wall day starts and ends at.
export function dayBounds(key: string, timeZone: string) {
  return { start: zonedInputToDate(key, timeZone), end: zonedInputToDate(addDateDays(key, 1), timeZone) };
}

export function rangeBounds(startKey: string, days: number, timeZone: string) {
  return { start: zonedInputToDate(startKey, timeZone), end: zonedInputToDate(addDateDays(startKey, days), timeZone) };
}

// Monday of the week containing `key`.
export function weekStartKey(key: string) {
  const weekday = new Date(`${key}T00:00:00Z`).getUTCDay() || 7;
  return addDateDays(key, 1 - weekday);
}

export function daysBetween(fromKey: string, toKey: string) {
  return Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86_400_000);
}

// Minutes since midnight of an instant, on the wall clock.
export function minutesIntoDay(value: string | number | Date, timeZone: string) {
  const parts = zonedParts(value, timeZone);
  return Number(parts.hour) * 60 + Number(parts.minute);
}

export function formatTime(value: string | number | Date, timeZone: string) {
  return new Date(value).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
}

// "09:30" or "09:30:00" (a day-plan block) as "9:30 AM".
export function formatClock(value: string | null | undefined) {
  if (!value) return "";
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

export function formatDayKey(key: string, options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

// "Today", "Tomorrow", "Yesterday", a weekday within the next week, else a date.
export function relativeDayLabel(key: string, today: string) {
  const diff = daysBetween(today, key);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return formatDayKey(key, { weekday: "long" });
  const sameYear = key.slice(0, 4) === today.slice(0, 4);
  return formatDayKey(key, { weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

// Task due dates are stored as midnight UTC; the date part is the due day.
export function dueKey(value: string | null | undefined) {
  if (!value) return "";
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
}

export function dueLabel(value: string | null | undefined, today: string) {
  const key = dueKey(value);
  if (!key) return "";
  const diff = daysBetween(today, key);
  if (diff < 0) return `${-diff}d late`;
  return relativeDayLabel(key, today);
}

export function formatRelativeTime(value: string, now = Date.now()) {
  const seconds = Math.round((now - Date.parse(value)) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// A wall date and time ("2026-11-27", "14:30") in the member's zone, as an instant.
export function wallToInstant(key: string, time: string, timeZone: string) {
  return zonedInputToDate(`${key}T${time}`, timeZone);
}

export function wallTimeOf(value: string | number | Date, timeZone: string) {
  const parts = zonedParts(value, timeZone);
  return `${parts.hour}:${parts.minute}`;
}
