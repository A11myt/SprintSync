/**
 * burndown.ts
 * Pure sprint burndown computation from the current task state plus the
 * activity log (TaskEvent). No DB/Next imports.
 *
 * Idea: start from today's state of every relevant task and undo all events
 * that happened after a point in time T (newest first, field = fromValue).
 * What is left is the state at T. That is done for the end of every sprint day.
 *
 * Days are calendar days in UTC (sprint dates are plain `YYYY-MM-DD`).
 * Tasks without estimate count 0 points but are included in the task counts.
 */

import { isIsoDate } from "./validation";

export interface BurndownTask {
  id:       string;
  sprint:   string | null;
  status:   string;
  estimate: number | null;
  archived: boolean;
  created:  string; // ISO timestamp (createdAt)
}

export interface BurndownEvent {
  taskId:    string;
  field:     string;
  fromValue: string | null;
  toValue:   string | null;
  created:   string; // ISO timestamp
}

export interface BurndownDay {
  date:           string;         // YYYY-MM-DD
  remaining:      number | null;  // open story points at end of day; null = future
  remainingTasks: number | null;
  scope:          number | null;  // all story points in the sprint (open + done)
  scopeTasks:     number | null;
  ideal:          number;
}

export interface Burndown {
  sprintId:  string;
  days:      BurndownDay[];
  /** Story points in the sprint at the end of the first day (basis for the ideal line). */
  committed: number;
  /**
   * True when the activity log started after the sprint began. Changes before
   * the log existed are unknown, so earlier days show today's state as a guess.
   */
  approximate: boolean;
}

/** Longest sprint we draw (protects against typos like 2062 instead of 2026). */
export const MAX_SPRINT_DAYS = 120;

interface State {
  exists:   boolean;
  sprint:   string | null;
  status:   string;
  estimate: number | null;
  archived: boolean;
}

/** Undoes one event on a task state (mutates `s`). */
function undo(s: State, ev: BurndownEvent): void {
  switch (ev.field) {
    case "created":  s.exists   = false; break;
    case "sprint":   s.sprint   = ev.fromValue; break;
    case "status":   s.status   = ev.fromValue ?? "backlog"; break;
    case "archived": s.archived = ev.fromValue === "true"; break;
    case "estimate": {
      const n = ev.fromValue === null ? null : Number(ev.fromValue);
      s.estimate = n === null || Number.isNaN(n) ? null : n;
      break;
    }
  }
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Exclusive end of a UTC day as epoch ms. */
function endOfDay(date: string): number {
  return Date.parse(`${addDays(date, 1)}T00:00:00Z`);
}

/** Every date from `start` to `end` inclusive (empty if invalid or too long). */
export function sprintDays(start: string, end: string): string[] {
  if (!isIsoDate(start) || !isIsoDate(end) || end < start) return [];
  const days: string[] = [];
  for (let d = start; d <= end && days.length < MAX_SPRINT_DAYS; d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * Computes the burndown for one sprint.
 *
 * @param tasks     every task that is or ever was in the sprint (including archived ones)
 * @param events    their events (any order); older events than the sprint start may be omitted
 * @param now       current time (ISO) – days after it have `remaining: null`
 * @param logStart  time of the very first TaskEvent overall (null = no events yet)
 * @returns null when the sprint has no valid start/end date
 */
export function computeBurndown(input: {
  sprintId:  string;
  startDate: string;
  endDate:   string;
  tasks:     BurndownTask[];
  events:    BurndownEvent[];
  now:       string;
  logStart:  string | null;
}): Burndown | null {
  const days = sprintDays(input.startDate, input.endDate);
  if (!days.length) return null;

  const nowMs = Date.parse(input.now);
  const byTask = new Map<string, BurndownEvent[]>();
  for (const ev of input.events) {
    const list = byTask.get(ev.taskId) ?? [];
    list.push(ev);
    byTask.set(ev.taskId, list);
  }
  for (const list of byTask.values()) list.sort((a, b) => b.created.localeCompare(a.created)); // newest first

  const stateAt = (t: BurndownTask, at: number): State => {
    const s: State = {
      exists:   Date.parse(t.created) < at,
      sprint:   t.sprint,
      status:   t.status,
      estimate: t.estimate,
      archived: t.archived,
    };
    for (const ev of byTask.get(t.id) ?? []) {
      if (Date.parse(ev.created) < at) break;
      undo(s, ev);
    }
    return s;
  };

  const measured = days.map(date => {
    const end = endOfDay(date);
    // The first day is always measured (planning happens on it); later days only up to now.
    if (date !== days[0] && end - 86_400_000 > nowMs) return null;
    const at = Math.min(end, nowMs);
    let remaining = 0, remainingTasks = 0, scope = 0, scopeTasks = 0;
    for (const t of input.tasks) {
      const s = stateAt(t, at);
      if (!s.exists || s.archived || s.sprint !== input.sprintId) continue;
      const pts = s.estimate ?? 0;
      scope += pts; scopeTasks++;
      if (s.status !== "done") { remaining += pts; remainingTasks++; }
    }
    return { remaining, remainingTasks, scope, scopeTasks };
  });

  const committed = measured[0]?.scope ?? 0;
  const span = Math.max(days.length - 1, 1);

  return {
    sprintId: input.sprintId,
    committed,
    approximate: input.logStart === null || Date.parse(input.logStart) > Date.parse(`${days[0]}T00:00:00Z`),
    days: days.map((date, i) => ({
      date,
      remaining:      measured[i]?.remaining      ?? null,
      remainingTasks: measured[i]?.remainingTasks ?? null,
      scope:          measured[i]?.scope          ?? null,
      scopeTasks:     measured[i]?.scopeTasks     ?? null,
      ideal:          Math.round((committed * (1 - i / span)) * 10) / 10,
    })),
  };
}
