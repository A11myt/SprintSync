/**
 * velocity.ts
 * Pure velocity math over stored sprint reports (see sprint-report.ts):
 * completed points per closed sprint, a rolling average, and a planning hint
 * ("planned X pts vs. Ø Y pts"). No DB/Next imports.
 */

import type { SprintReport } from "./sprint-report";

/** How many of the most recent closed sprints the average uses. */
export const VELOCITY_WINDOW = 3;

/** planned/average above OVER is flagged as over-commitment, below UNDER as a light sprint. */
export const OVER_COMMIT_RATIO  = 1.2;
export const UNDER_COMMIT_RATIO = 0.8;

export interface VelocityEntry {
  sprintId:  string;
  title:     string;
  endDate:   string;
  committed: number;
  completed: number;
}

export interface Velocity {
  /** Closed sprints with a report, oldest first. */
  entries: VelocityEntry[];
  /** Mean completed points of the last `window` entries, null without any report. Rounded to 1 decimal. */
  average: number | null;
  /** Number of sprints the average is based on (≤ window). */
  basedOn: number;
  window:  number;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Builds the velocity series. Reports are ordered by sprint end date, then by
 * closing time (sprints closed early/late still sort by their plan), so the
 * "last N" are the most recent sprints the team actually finished.
 */
export function computeVelocity(
  reports: readonly SprintReport[],
  window = VELOCITY_WINDOW,
): Velocity {
  const entries = reports
    .slice()
    .sort((a, b) =>
      (a.endDate || "").localeCompare(b.endDate || "") ||
      (a.closedAt || "").localeCompare(b.closedAt || ""))
    .map(r => ({
      sprintId:  r.sprintId,
      title:     r.sprintTitle,
      endDate:   r.endDate,
      committed: r.committedPoints,
      completed: r.completedPoints,
    }));

  const w      = Math.max(1, Math.floor(window));
  const recent = entries.slice(-w);
  const average = recent.length
    ? round1(recent.reduce((s, e) => s + e.completed, 0) / recent.length)
    : null;

  return { entries, average, basedOn: recent.length, window: w };
}

export type PlanningLevel = "over" | "ok" | "under" | "unknown";

export interface PlanningHint {
  planned: number;
  average: number | null;
  basedOn: number;
  /** planned / average, null when there is no (non-zero) average. Rounded to 2 decimals. */
  ratio:   number | null;
  level:   PlanningLevel;
  /** Short English sentence for the UI, e.g. "Planned 34 pts · Ø 21 pts (last 3 sprints)". */
  text:    string;
}

export function planningHint(planned: number, velocity: Velocity): PlanningHint {
  const { average, basedOn } = velocity;
  const pts = (n: number) => `${n} ${n === 1 ? "pt" : "pts"}`;
  const base = `Planned ${pts(planned)}`;

  if (average === null || average <= 0) {
    return {
      planned, average, basedOn, ratio: null, level: "unknown",
      text: average === null
        ? `${base} · no velocity yet`
        : `${base} · Ø 0 pts (last ${basedOn === 1 ? "sprint" : `${basedOn} sprints`})`,
    };
  }

  const ratio = Math.round((planned / average) * 100) / 100;
  const level: PlanningLevel =
    ratio > OVER_COMMIT_RATIO  ? "over"  :
    ratio < UNDER_COMMIT_RATIO ? "under" : "ok";

  return {
    planned, average, basedOn, ratio, level,
    text: `${base} · Ø ${pts(average)} (last ${basedOn === 1 ? "sprint" : `${basedOn} sprints`})`,
  };
}
