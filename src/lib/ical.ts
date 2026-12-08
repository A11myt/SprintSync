// Pure iCalendar (RFC 5545) export for the calendar subscription feed
// (no DB/Next imports). Tasks with a due date become all-day events on that
// day, sprints all-day events from start to end date.

import { addDays, isDay } from "./due";

export interface IcalTask {
  id: string; title: string; status: string; priority: string;
  due?: string | null; assignee?: string | null; sprint?: string | null; epic?: string | null;
  updated?: string;
}
export interface IcalSprint {
  id: string; title: string; goal?: string; status: string; startDate: string; endDate: string;
}

/** Feed tokens: 32 url-safe characters (24 random bytes, base64url). */
export const CALENDAR_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

/** Token from the feed path segment; a trailing ".ics" is allowed for calendar apps. */
export function parseFeedToken(segment: string): string | null {
  const token = segment.endsWith(".ics") ? segment.slice(0, -4) : segment;
  return CALENDAR_TOKEN_RE.test(token) ? token : null;
}

/** Escapes TEXT values: backslash, semicolon, comma and newlines. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Folds a content line to at most 75 octets per line (continuation lines
 * start with a space). Never splits a UTF-8 multi-byte character.
 */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines lose one octet to the space
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const dateValue = (day: string) => day.replace(/-/g, "");

/** UTC timestamp in iCal form, e.g. 20261208T101500Z. */
export function stampValue(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const STATUS_LABEL: Record<string, string> = {
  backlog: "Backlog", todo: "To Do", "in-progress": "In Progress", review: "Review", done: "Done",
};

export function buildCalendar(opts: {
  tasks:   readonly IcalTask[];
  sprints: readonly IcalSprint[];
  /** Base URL of the app (no trailing slash) for links back, optional. */
  appUrl?: string;
  /** Shown as calendar name, e.g. "SprintSync – anna". */
  name:    string;
  now?:    Date;
  /** Sprint titles by id for task descriptions. */
  sprintTitles?: ReadonlyMap<string, string>;
  epicTitles?:   ReadonlyMap<string, string>;
}): string {
  const stamp = stampValue(opts.now ?? new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SprintSync//Calendar Feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(opts.name)}`,
    // Hint for clients that honour it: refresh hourly.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];

  for (const t of opts.tasks) {
    if (!isDay(t.due)) continue;
    const done = t.status === "done";
    const details = [
      `Status: ${STATUS_LABEL[t.status] ?? t.status}`,
      `Priority: ${t.priority}`,
      t.assignee ? `Assignee: @${t.assignee}` : null,
      t.sprint ? `Sprint: ${opts.sprintTitles?.get(t.sprint) ?? t.sprint}` : null,
      t.epic ? `Epic: ${opts.epicTitles?.get(t.epic) ?? t.epic}` : null,
    ].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:task-${t.id}@sprintsync`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateValue(t.due)}`,
      `DTEND;VALUE=DATE:${dateValue(addDays(t.due, 1))}`,
      `SUMMARY:${escapeText(`${done ? "✓ " : ""}${t.title}`)}`,
      `DESCRIPTION:${escapeText(details)}`,
      `CATEGORIES:${escapeText(STATUS_LABEL[t.status] ?? t.status)}`,
      "TRANSP:TRANSPARENT",
      ...(t.priority === "urgent" ? ["PRIORITY:1"] : t.priority === "high" ? ["PRIORITY:3"] : []),
      ...(opts.appUrl ? [`URL:${opts.appUrl}/calendar?month=${t.due.slice(0, 7)}`] : []),
      "END:VEVENT",
    );
  }

  for (const s of opts.sprints) {
    if (!isDay(s.startDate)) continue;
    const end = isDay(s.endDate) && s.endDate >= s.startDate ? s.endDate : s.startDate;
    lines.push(
      "BEGIN:VEVENT",
      `UID:sprint-${s.id}@sprintsync`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateValue(s.startDate)}`,
      `DTEND;VALUE=DATE:${dateValue(addDays(end, 1))}`,
      `SUMMARY:${escapeText(`Sprint: ${s.title}`)}`,
      ...(s.goal ? [`DESCRIPTION:${escapeText(`Goal: ${s.goal}`)}`] : []),
      "TRANSP:TRANSPARENT",
      ...(opts.appUrl ? [`URL:${opts.appUrl}/sprints`] : []),
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** New random feed token (24 bytes → 32 base64url chars). */
export function newCalendarToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}
