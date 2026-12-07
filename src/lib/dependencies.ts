/**
 * dependencies.ts
 * Rules for "blocked by" links between tasks. An edge `blocker → blocked`
 * means: `blocked` cannot really go on until `blocker` is done. Only this one
 * direction is stored; "blocks" is the same edge read from the other side.
 * No DB/Next imports so it can be unit-tested directly.
 *
 * Rules:
 * - no self-links, no duplicates, no cycles (A blocks B blocks A)
 * - a task is "blocked" while at least one blocker is open (status ≠ done)
 *   and not archived – archived blockers no longer hold anything up
 * - at most MAX_BLOCKERS blockers per task (keeps the UI and checks cheap)
 */

export const MAX_BLOCKERS = 30;

export interface DependencyEdge {
  blockerId: string;
  blockedId: string;
}

/** The part of a task the dependency rules and views need. */
export interface DependencyTask {
  id:        string;
  title:     string;
  status:    string;
  archived:  boolean;
  assignee?: string | null;
}

export interface DependencyView {
  /** Tasks this one waits for. */
  blockedBy: DependencyTask[];
  /** Tasks that wait for this one. */
  blocks:    DependencyTask[];
  /** True while at least one blocker is open (see isOpenBlocker). */
  blocked:   boolean;
}

/** A blocker holds the task up while it is neither done nor archived. */
export function isOpenBlocker(t: Pick<DependencyTask, "status" | "archived">): boolean {
  return !t.archived && t.status !== "done";
}

export function isBlocked(blockers: readonly Pick<DependencyTask, "status" | "archived">[]): boolean {
  return blockers.some(isOpenBlocker);
}

/** Open blockers first, then by title – the order shown in the task dialog. */
function byOpenThenTitle(a: DependencyTask, b: DependencyTask): number {
  return Number(isOpenBlocker(b)) - Number(isOpenBlocker(a)) || a.title.localeCompare(b.title);
}

/** Builds the view of one task from its edges and the tasks they point to. */
export function dependencyView(
  taskId: string,
  edges: readonly DependencyEdge[],
  tasks: ReadonlyMap<string, DependencyTask>,
): DependencyView {
  const pick = (ids: string[]) =>
    ids.map(id => tasks.get(id)).filter((t): t is DependencyTask => !!t).sort(byOpenThenTitle);
  const blockedBy = pick(edges.filter(e => e.blockedId === taskId).map(e => e.blockerId));
  const blocks    = pick(edges.filter(e => e.blockerId === taskId).map(e => e.blockedId));
  return { blockedBy, blocks, blocked: isBlocked(blockedBy) };
}

/**
 * Ids of all tasks that currently count as blocked, from all edges and the
 * blockers' state. `blockers` only needs the tasks that appear as blockerId.
 */
export function blockedTaskIds(
  edges: readonly DependencyEdge[],
  blockers: ReadonlyMap<string, Pick<DependencyTask, "status" | "archived">>,
): Set<string> {
  const out = new Set<string>();
  for (const e of edges) {
    const b = blockers.get(e.blockerId);
    if (b && isOpenBlocker(b)) out.add(e.blockedId);
  }
  return out;
}

/** True if `to` can be reached from `from` by following blocker → blocked edges. */
function reaches(from: string, to: string, edges: readonly DependencyEdge[]): boolean {
  const next = new Map<string, string[]>();
  for (const e of edges) {
    const list = next.get(e.blockerId);
    if (list) list.push(e.blockedId);
    else next.set(e.blockerId, [e.blockedId]);
  }
  const seen  = new Set<string>([from]);
  const stack = [from];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === to) return true;
    for (const n of next.get(cur) ?? []) {
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return false;
}

export type AddDependencyProblem = "self" | "duplicate" | "cycle" | "too-many";

/**
 * Why `blockerId → taskId` cannot be added to `edges`, or null if it can.
 * A cycle appears if the new blocker already (transitively) waits for the task.
 */
export function addDependencyProblem(
  taskId: string,
  blockerId: string,
  edges: readonly DependencyEdge[],
): AddDependencyProblem | null {
  if (taskId === blockerId) return "self";
  if (edges.some(e => e.blockerId === blockerId && e.blockedId === taskId)) return "duplicate";
  if (edges.filter(e => e.blockedId === taskId).length >= MAX_BLOCKERS) return "too-many";
  if (reaches(taskId, blockerId, edges)) return "cycle";
  return null;
}

export const DEPENDENCY_PROBLEM_TEXT: Record<AddDependencyProblem, string> = {
  self:       "A task cannot block itself.",
  duplicate:  "This task is already a blocker.",
  cycle:      "That would create a cycle: the other task already waits for this one.",
  "too-many": `A task can have at most ${MAX_BLOCKERS} blockers.`,
};

/** Validates `{ blocker: "<task id>" }` (POST body) – also used for the DELETE query. */
export function parseBlockerId(input: unknown): { ok: true; value: string } | { ok: false; errors: string[] } {
  const raw = typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>).blocker
    : undefined;
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, errors: ["blocker must be a task id"] };
  const id = raw.trim();
  if (id.length > 100) return { ok: false, errors: ["blocker must be a task id"] };
  return { ok: true, value: id };
}
