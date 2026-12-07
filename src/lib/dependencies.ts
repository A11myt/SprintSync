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

/**
 * Tasks that may be added as blockers of `taskId`, matching `query` (title or
 * id, case-insensitive; every word must match). Leaves out the task itself,
 * existing blockers and tasks it directly blocks (those would form a cycle –
 * deeper cycles are refused by the server). Open tasks first, at most `limit`.
 */
export function blockerCandidates<T extends { id: string; title: string; status: string }>(
  taskId: string,
  query: string,
  tasks: readonly T[],
  view: Pick<DependencyView, "blockedBy" | "blocks">,
  limit = 8,
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const skip = new Set([taskId, ...view.blockedBy.map(t => t.id), ...view.blocks.map(t => t.id)]);
  return tasks
    .filter(t => !skip.has(t.id))
    .filter(t => {
      const hay = `${t.title} ${t.id}`.toLowerCase();
      return words.every(w => hay.includes(w));
    })
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.title.localeCompare(b.title))
    .slice(0, limit);
}

/**
 * Open blockers of `taskId` from all edges and the currently loaded tasks.
 * Blockers missing from `tasks` are archived (lists only hold active tasks)
 * and therefore do not block.
 */
export function openBlockersOf<T extends { id: string; status: string }>(
  taskId: string,
  edges: readonly DependencyEdge[],
  tasks: ReadonlyMap<string, T>,
): T[] {
  return edges
    .filter(e => e.blockedId === taskId)
    .map(e => tasks.get(e.blockerId))
    .filter((t): t is T => !!t && t.status !== "done");
}

/** Replaces all edges of `taskId` with the ones in a fresh view (after a change in the dialog). */
export function applyDependencyView(
  edges: readonly DependencyEdge[],
  taskId: string,
  view: Pick<DependencyView, "blockedBy" | "blocks">,
): DependencyEdge[] {
  return [
    ...edges.filter(e => e.blockedId !== taskId && e.blockerId !== taskId),
    ...view.blockedBy.map(b => ({ blockerId: b.id, blockedId: taskId })),
    ...view.blocks.map(b => ({ blockerId: taskId, blockedId: b.id })),
  ];
}

/** Message for the "move a blocked task to In Progress?" confirmation. */
export function blockedMoveWarning(title: string, openBlockers: readonly { title: string }[]): string {
  const names = openBlockers.slice(0, 3).map(b => `• ${b.title}`);
  if (openBlockers.length > 3) names.push(`• … and ${openBlockers.length - 3} more`);
  return `“${title}” is still blocked by:\n${names.join("\n")}\n\nMove it anyway?`;
}

// ─── Obsidian sync ────────────────────────────────────────────

/** One task's complete blocker list as sent by the vault (`blockedBy` in the frontmatter). */
export interface SyncBlockers {
  id:        string;
  blockedBy: readonly string[];
}

export type SyncDependencyPlan =
  | { ok: true; add: DependencyEdge[]; remove: DependencyEdge[] }
  | { ok: false; errors: string[] };

const edgeKey = (e: DependencyEdge) => `${e.blockerId}\u0000${e.blockedId}`;

/**
 * Returns one cycle in `edges` as a list of task ids (first id repeated at the
 * end, e.g. [a, b, a]), or null if the graph has none.
 */
export function findCycle(edges: readonly DependencyEdge[]): string[] | null {
  const next = new Map<string, string[]>();
  for (const e of edges) {
    const list = next.get(e.blockerId);
    if (list) list.push(e.blockedId);
    else next.set(e.blockerId, [e.blockedId]);
  }
  const state = new Map<string, "open" | "done">();
  for (const start of [...next.keys()].sort()) {
    if (state.has(start)) continue;
    // Iterative DFS; `path` holds the current chain of open nodes.
    const path: string[] = [start];
    const iters = [0];
    state.set(start, "open");
    while (path.length) {
      const cur  = path[path.length - 1];
      const outs = next.get(cur) ?? [];
      const i    = iters[iters.length - 1]++;
      if (i >= outs.length) {
        state.set(cur, "done");
        path.pop();
        iters.pop();
        continue;
      }
      const n = outs[i];
      const s = state.get(n);
      if (s === "open") return [...path.slice(path.indexOf(n)), n];
      if (!s) {
        state.set(n, "open");
        path.push(n);
        iters.push(0);
      }
    }
  }
  return null;
}

/**
 * Plans how the vault's `blockedBy` lists change the stored edges. Each listed
 * task's blockers are replaced by exactly its list; tasks not listed keep
 * theirs. Self-links, unknown task ids, more than MAX_BLOCKERS blockers and
 * cycles in the resulting graph reject the whole sync (all-or-nothing).
 */
export function planSyncDependencies(
  edges: readonly DependencyEdge[],
  incoming: readonly SyncBlockers[],
  knownTaskIds: ReadonlySet<string>,
): SyncDependencyPlan {
  const errors: string[] = [];
  const replaced = new Set<string>();
  const wanted: DependencyEdge[] = [];
  for (const t of incoming) {
    replaced.add(t.id);
    const ids = [...new Set(t.blockedBy)];
    if (ids.length > MAX_BLOCKERS) errors.push(`task ${t.id}: at most ${MAX_BLOCKERS} blockers`);
    for (const b of ids) {
      if (b === t.id) errors.push(`task ${t.id}: cannot be blocked by itself`);
      else if (!knownTaskIds.has(b)) errors.push(`task ${t.id}: unknown blocker "${b}"`);
      else wanted.push({ blockerId: b, blockedId: t.id });
    }
  }
  if (errors.length) return { ok: false, errors };

  const kept  = edges.filter(e => !replaced.has(e.blockedId));
  const after = [...kept, ...wanted];
  const cycle = findCycle(after);
  if (cycle) return { ok: false, errors: [`blockedBy forms a cycle: ${cycle.join(" → ")}`] };

  const before = new Set(edges.map(edgeKey));
  const now    = new Set(wanted.map(edgeKey));
  return {
    ok:     true,
    add:    wanted.filter(e => !before.has(edgeKey(e))),
    remove: edges.filter(e => replaced.has(e.blockedId) && !now.has(edgeKey(e))),
  };
}

/** Blocker ids per blocked task, sorted – the `blockedBy` lists of the sync export. */
export function blockersByTask(edges: readonly DependencyEdge[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of edges) {
    const list = out.get(e.blockedId);
    if (list) list.push(e.blockerId);
    else out.set(e.blockedId, [e.blockerId]);
  }
  for (const list of out.values()) list.sort();
  return out;
}
