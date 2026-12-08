// Pure helpers for due dates (no DB/Next imports).
//
// `Task.due` is a plain "YYYY-MM-DD" string (validated in validation.ts), so
// everything here works on day strings in the viewer's local calendar – no
// time zones, no Date arithmetic on the stored value except via UTC noon.

/** Days ahead (after today) that still count as "due soon". */
export const DUE_SOON_DAYS = 3;

export type DueState = "overdue" | "today" | "soon" | "later" | "none" | "done";

/** Due filter values for board/backlog (persisted in a cookie per page). */
export const DUE_FILTERS = ["overdue", "today", "week", "none", "any"] as const;
export type DueFilter = (typeof DUE_FILTERS)[number] | "";

export const DUE_FILTER_LABELS: Record<Exclude<DueFilter, "">, string> = {
  overdue: "Overdue",
  today:   "Due today or overdue",
  week:    "Due within 7 days",
  none:    "No due date",
  any:     "Has due date",
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is string {
  return typeof value === "string" && DAY_RE.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

/** Local calendar day of `now` as "YYYY-MM-DD". */
export function localDay(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** `day` shifted by `delta` calendar days (DST-safe: works in UTC). */
export function addDays(day: string, delta: number): string {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + delta);
  return t.toISOString().slice(0, 10);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/**
 * Due state of a task relative to `today`. Done tasks are never overdue;
 * unparsable values (old data) count as "none".
 */
export function dueState(
  task: { due?: string | null; status?: string },
  today: string,
): DueState {
  if (!isDay(task.due)) return "none";
  if (task.status === "done") return "done";
  const diff = daysBetween(today, task.due);
  if (diff < 0)              return "overdue";
  if (diff === 0)            return "today";
  if (diff <= DUE_SOON_DAYS) return "soon";
  return "later";
}

/**
 * Short label for a badge: "3d overdue", "today", "tomorrow", "in 2d" or the
 * date itself ("12-24", with year if it differs from today's).
 */
export function dueLabel(due: string, today: string, status?: string): string {
  if (!isDay(due)) return due;
  const short = due.slice(0, 4) === today.slice(0, 4) ? due.slice(5) : due;
  if (status === "done") return short;
  const diff = daysBetween(today, due);
  if (diff < 0)   return diff === -1 ? "1d overdue" : `${-diff}d overdue`;
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff <= DUE_SOON_DAYS) return `in ${diff}d`;
  return short;
}

export function isDueFilter(value: string): value is DueFilter {
  return value === "" || (DUE_FILTERS as readonly string[]).includes(value);
}

/** True if the task passes the due filter. Unknown filter values match everything. */
export function matchesDue(
  task: { due?: string | null; status?: string },
  filter: string,
  today: string,
): boolean {
  if (!filter || !isDueFilter(filter)) return true;
  const hasDue = isDay(task.due);
  switch (filter) {
    case "none": return !hasDue;
    case "any":  return hasDue;
  }
  if (!hasDue || task.status === "done") return false;
  const diff = daysBetween(today, task.due as string);
  switch (filter) {
    case "overdue": return diff < 0;
    case "today":   return diff <= 0;
    case "week":    return diff <= 7;
  }
  return true;
}

/** Sort key: overdue first, then by date; tasks without date last. */
export function compareDue(a: { due?: string | null }, b: { due?: string | null }): number {
  const ad = isDay(a.due) ? a.due : null;
  const bd = isDay(b.due) ? b.due : null;
  if (ad && bd) return ad < bd ? -1 : ad > bd ? 1 : 0;
  if (ad) return -1;
  if (bd) return 1;
  return 0;
}
