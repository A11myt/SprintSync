// Pure helpers for the /calendar month view (no DB/Next imports).
// Days are "YYYY-MM-DD" strings, weeks start on Monday (ISO).

import { addDays, compareDue, isDay } from "./due";

/** "YYYY-MM" of a day. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function isMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Month shifted by `delta` months ("2026-12", 1 → "2027-01"). */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** ISO weekday of a day: 0 = Monday … 6 = Sunday. */
export function weekday(day: string): number {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * Weeks (Monday–Sunday) that cover the month. Each week has 7 day strings;
 * days outside the month are included so the grid is always rectangular.
 */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  let day = addDays(first, -weekday(first));
  const next = `${addMonths(month, 1)}-01`;
  const weeks: string[][] = [];
  while (day < next) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) { week.push(day); day = addDays(day, 1); }
    weeks.push(week);
  }
  return weeks;
}

/** Tasks grouped by due day (only valid days), each list sorted by priority then title. */
export function tasksByDay<T extends { due?: string | null; priority?: string; title: string }>(
  tasks: readonly T[],
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const t of tasks) {
    if (!isDay(t.due)) continue;
    const list = map.get(t.due);
    if (list) list.push(t); else map.set(t.due, [t]);
  }
  for (const list of map.values()) list.sort(comparePriority);
  return map;
}

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function comparePriority(a: { priority?: string; title: string }, b: { priority?: string; title: string }): number {
  const pa = PRIORITY_ORDER[a.priority ?? ""] ?? 4;
  const pb = PRIORITY_ORDER[b.priority ?? ""] ?? 4;
  return pa - pb || a.title.localeCompare(b.title);
}

export interface SprintSpan {
  id:     string;
  title:  string;
  status: string;
  /** First and last day of the sprint that fall into this week. */
  from:   number; // weekday index 0–6
  to:     number;
  /** Sprint starts / ends inside this week (for rounded ends). */
  starts: boolean;
  ends:   boolean;
}

/**
 * Sprint bands for one week row. Sprints without valid dates are skipped;
 * a sprint whose end lies before its start is treated as a single day.
 */
export function sprintSpans(
  week: readonly string[],
  sprints: ReadonlyArray<{ id: string; title: string; status: string; startDate: string; endDate: string }>,
): SprintSpan[] {
  const first = week[0];
  const last  = week[week.length - 1];
  const spans: SprintSpan[] = [];
  for (const s of sprints) {
    if (!isDay(s.startDate)) continue;
    const start = s.startDate;
    const end   = isDay(s.endDate) && s.endDate >= start ? s.endDate : start;
    if (end < first || start > last) continue;
    const from = start <= first ? 0 : week.indexOf(start);
    const to   = end >= last ? week.length - 1 : week.indexOf(end);
    spans.push({ id: s.id, title: s.title, status: s.status, from, to, starts: start >= first, ends: end <= last });
  }
  return spans.sort((a, b) => a.from - b.from || b.to - a.to);
}

/**
 * Open tasks without (valid) due date, for the "no date" side list: tasks of
 * the given sprint if one is set, else everything that is not done.
 */
export function undatedTasks<T extends { due?: string | null; status: string; sprint?: string | null; title: string; priority?: string }>(
  tasks: readonly T[],
  sprintId?: string,
): T[] {
  return tasks
    .filter(t => !isDay(t.due) && t.status !== "done" && (!sprintId || t.sprint === sprintId))
    .sort(comparePriority);
}

/** Open tasks due before `today`, oldest first (shown above the grid). */
export function overdueTasks<T extends { due?: string | null; status: string }>(tasks: readonly T[], today: string): T[] {
  return tasks.filter(t => isDay(t.due) && t.due < today && t.status !== "done").sort(compareDue);
}
