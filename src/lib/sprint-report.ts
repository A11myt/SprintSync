/**
 * sprint-report.ts
 * Pure builder/reader for the snapshot stored when a sprint is closed.
 * Closing moves open tasks to the backlog and archives done ones, so without
 * this snapshot a closed sprint would show 0 tasks. No DB/Next imports.
 */

import type { Burndown } from "./burndown";

export const SPRINT_REPORT_VERSION = 1;

export interface SprintReportTask {
  id:       string;
  title:    string;
  status:   string;
  estimate: number | null;
  assignee: string | null;
}

export interface SprintReport {
  version:           number;
  sprintId:          string;
  sprintTitle:       string;
  goal:              string;
  startDate:         string;
  endDate:           string;
  closedAt:          string;        // ISO timestamp
  closedBy:          string | null;
  /** Points in the sprint at the end of its first day (from the burndown), else points at close. */
  committedPoints:   number;
  completedPoints:   number;
  completedTasks:    number;
  carriedOverPoints: number;
  carriedOverTasks:  number;
  /** Points at close minus committed points (positive = scope grew). */
  scopeChange:       number;
  /** completedPoints / committedPoints, null if nothing was committed. May exceed 1. */
  completionRate:    number | null;
  completed:         SprintReportTask[];
  carriedOver:       SprintReportTask[];
  burndown:          Burndown | null;
}

const byPointsThenTitle = (a: SprintReportTask, b: SprintReportTask) =>
  (b.estimate ?? 0) - (a.estimate ?? 0) || a.title.localeCompare(b.title);

export function buildSprintReport(input: {
  sprint:   { id: string; title: string; goal?: string; startDate: string; endDate: string };
  /** Non-archived tasks in the sprint at the moment of closing. */
  tasks:    SprintReportTask[];
  burndown: Burndown | null;
  closedAt: string;
  closedBy: string | null | undefined;
}): SprintReport {
  const { sprint, tasks, burndown } = input;
  const pts = (list: SprintReportTask[]) => list.reduce((sum, t) => sum + (t.estimate ?? 0), 0);

  const completed   = tasks.filter(t => t.status === "done").sort(byPointsThenTitle);
  const carriedOver = tasks.filter(t => t.status !== "done").sort(byPointsThenTitle);
  const finalScope  = pts(tasks);
  const committed   = burndown ? burndown.committed : finalScope;
  const done        = pts(completed);

  return {
    version:           SPRINT_REPORT_VERSION,
    sprintId:          sprint.id,
    sprintTitle:       sprint.title,
    goal:              sprint.goal ?? "",
    startDate:         sprint.startDate,
    endDate:           sprint.endDate,
    closedAt:          input.closedAt,
    closedBy:          input.closedBy ?? null,
    committedPoints:   committed,
    completedPoints:   done,
    completedTasks:    completed.length,
    carriedOverPoints: pts(carriedOver),
    carriedOverTasks:  carriedOver.length,
    scopeChange:       finalScope - committed,
    completionRate:    committed > 0 ? Math.round((done / committed) * 100) / 100 : null,
    completed,
    carriedOver,
    burndown,
  };
}

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Validates a stored report (JSON column). Returns null for anything that is
 * not a report of a known version, so old/corrupt rows never break the page.
 */
export function parseSprintReport(json: unknown): SprintReport | null {
  if (typeof json !== "object" || json === null) return null;
  const r = json as Partial<SprintReport>;
  if (r.version !== SPRINT_REPORT_VERSION || typeof r.sprintId !== "string") return null;
  const nums = [r.committedPoints, r.completedPoints, r.completedTasks, r.carriedOverPoints, r.carriedOverTasks, r.scopeChange];
  if (!nums.every(isNum)) return null;
  if (!Array.isArray(r.completed) || !Array.isArray(r.carriedOver)) return null;
  return r as SprintReport;
}

/**
 * Sprints that a sync payload moves into "closed" (from any other status, or
 * created as closed). Used to snapshot sprints closed from the Obsidian vault.
 * A sprint listed twice counts by its last entry, like the upserts do.
 */
export function newlyClosedSprintIds(
  before:   ReadonlyMap<string, string>,
  incoming: readonly { id: string; status: string }[],
): string[] {
  const finalStatus = new Map<string, string>();
  for (const s of incoming) finalStatus.set(s.id, s.status);
  return [...finalStatus]
    .filter(([id, status]) => status === "closed" && before.get(id) !== "closed")
    .map(([id]) => id);
}
