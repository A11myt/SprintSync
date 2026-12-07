"use client";

import { useEffect, useMemo, useState } from "react";
import {
  blockerCandidates, isOpenBlocker,
  type DependencyTask, type DependencyView,
} from "@/lib/dependencies";

interface CandidateTask {
  id:     string;
  title:  string;
  status: string;
}

const STATUS_LABEL: Record<string, string> = {
  backlog: "Backlog", todo: "To Do", "in-progress": "In Progress", review: "Review", done: "Done",
};

/**
 * "Blocked by" / "Blocks" section of the task dialog. Loads the dependencies
 * of `taskId`, lets the user add a blocker via search (all open tasks are
 * fetched once, the first time the picker opens) and remove blockers.
 * `onChanged` fires after every successful change (e.g. to refresh history).
 */
export default function TaskDependencies({
  taskId,
  onOpenTask,
  onChanged,
}: {
  taskId:      string;
  onOpenTask?: (id: string) => void;
  onChanged?:  (view: DependencyView) => void;
}) {
  const [view, setView]       = useState<DependencyView | null>(null);
  const [error, setError]     = useState("");
  const [busy, setBusy]       = useState(false);
  const [picking, setPicking] = useState(false);
  const [query, setQuery]     = useState("");
  const [active, setActive]   = useState(0);
  const [all, setAll]         = useState<CandidateTask[] | null>(null);

  useEffect(() => {
    fetch(`/api/tasks/${taskId}/dependencies`)
      .then(r => (r.ok ? r.json() : null))
      .then(v => setView(v ?? { blockedBy: [], blocks: [], blocked: false }))
      .catch(() => setView({ blockedBy: [], blocks: [], blocked: false }));
  }, [taskId]);

  useEffect(() => {
    if (!picking || all) return;
    fetch("/api/tasks")
      .then(r => (r.ok ? r.json() : []))
      .then(setAll)
      .catch(() => setAll([]));
  }, [picking, all]);

  const candidates = useMemo(
    () => (view && all ? blockerCandidates(taskId, query, all, view) : []),
    [taskId, query, all, view],
  );

  const apply = async (res: Response, fallback: string) => {
    if (res.ok) {
      const next: DependencyView = await res.json();
      setView(next);
      onChanged?.(next);
      return true;
    }
    const json = await res.json().catch(() => ({}));
    setError(json.error ?? fallback);
    return false;
  };

  const add = async (blocker: CandidateTask) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const ok = await apply(await fetch(`/api/tasks/${taskId}/dependencies`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ blocker: blocker.id }),
    }), "Failed to add the blocker");
    setBusy(false);
    if (ok) { setQuery(""); setPicking(false); }
  };

  const remove = async (blocker: DependencyTask) => {
    if (busy) return;
    setBusy(true);
    setError("");
    await apply(
      await fetch(`/api/tasks/${taskId}/dependencies?blocker=${encodeURIComponent(blocker.id)}`, { method: "DELETE" }),
      "Failed to remove the blocker",
    );
    setBusy(false);
  };

  if (!view) return null;
  const openCount = view.blockedBy.filter(isOpenBlocker).length;

  const row = (t: DependencyTask, removable: boolean) => {
    const open = isOpenBlocker(t);
    return (
      <li key={t.id} className="group flex items-center gap-2 text-xs">
        <span
          className={`text-[9px] leading-none px-1 py-[2px] rounded-[1px] border border-divider bg-overlay shrink-0
                      ${t.archived ? "text-dim" : t.status === "done" ? "text-success" : "text-muted"}`}
        >
          {t.archived ? "Archived" : STATUS_LABEL[t.status] ?? t.status}
        </span>
        {onOpenTask && !t.archived ? (
          <button
            type="button"
            onClick={() => onOpenTask(t.id)}
            className={`flex-1 min-w-0 truncate text-left bg-transparent border-0 p-0 cursor-pointer hover:underline
                        ${open || !removable ? "text-ink" : "text-muted line-through"}`}
          >
            {t.title}
          </button>
        ) : (
          <span className={`flex-1 min-w-0 truncate ${open || !removable ? "text-ink" : "text-muted line-through"}`}>
            {t.title}
          </span>
        )}
        {removable && (
          <button
            type="button"
            title="Remove blocker"
            disabled={busy}
            onClick={() => remove(t)}
            className="text-dim hover:text-error bg-transparent border-0 p-0 cursor-pointer text-[10px]
                       opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
          >✕</button>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-2 pt-1 border-t border-secondary" data-testid="task-dependencies">
      <div className="flex items-center gap-2">
        <span className="label text-dim">
          Blocked by{view.blockedBy.length > 0 && ` · ${view.blockedBy.length}`}
        </span>
        {view.blocked && (
          <span className="text-[9px] leading-none px-1 py-[2px] rounded-[1px] border border-error/40 text-error">
            ⛔ blocked{openCount > 1 && ` by ${openCount}`}
          </span>
        )}
        {!picking && (
          <button
            type="button"
            onClick={() => { setPicking(true); setError(""); }}
            className="ml-auto text-[10px] text-dim hover:text-ink bg-transparent border-0 p-0 cursor-pointer"
          >
            + Add blocker
          </button>
        )}
      </div>

      {view.blockedBy.length > 0 && (
        <ul className="flex flex-col gap-1 list-none m-0 p-0">{view.blockedBy.map(t => row(t, true))}</ul>
      )}

      {picking && (
        <div className="relative">
          <input
            autoFocus
            value={query}
            onChange={e => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={e => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!candidates.length) return;
                const step = e.key === "ArrowDown" ? 1 : -1;
                setActive(i => (i + step + candidates.length) % candidates.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                const c = candidates[Math.min(active, candidates.length - 1)];
                if (c) add(c);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setPicking(false);
                setQuery("");
              }
            }}
            onBlur={() => { if (!query) setPicking(false); }}
            placeholder="Search a task that blocks this one…"
            aria-label="Search blocking task"
            aria-autocomplete="list"
            aria-controls="blocker-candidates"
            className="field-input w-full py-1 text-xs"
          />
          {query.trim() && (
            <ul
              id="blocker-candidates"
              role="listbox"
              className="mt-1 rounded border border-secondary bg-surface py-1 text-xs list-none mb-0 mx-0"
            >
              {all === null && <li className="px-2 py-1 text-dim">Loading…</li>}
              {all !== null && candidates.length === 0 && <li className="px-2 py-1 text-dim">No matching task</li>}
              {candidates.map((c, i) => (
                <li
                  key={c.id}
                  role="option"
                  aria-selected={i === active}
                  // mousedown (not click) so the input keeps focus
                  onMouseDown={e => { e.preventDefault(); add(c); }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex items-center gap-2 px-2 py-1 cursor-pointer ${i === active ? "bg-secondary text-ink" : "text-muted"}`}
                >
                  <span className="flex-1 min-w-0 truncate">{c.title}</span>
                  <span className="text-[10px] text-dim shrink-0">{STATUS_LABEL[c.status] ?? c.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {view.blocks.length > 0 && (
        <>
          <span className="label text-dim">Blocks · {view.blocks.length}</span>
          <ul className="flex flex-col gap-1 list-none m-0 p-0">{view.blocks.map(t => row(t, false))}</ul>
        </>
      )}

      {error && <div className="form-error">{error}</div>}
    </div>
  );
}

/** Small "⛔ blocked" badge for board cards and backlog rows; nothing if `blockers` is empty. */
export function BlockedBadge({ blockers }: { blockers: readonly { title: string }[] }) {
  if (blockers.length === 0) return null;
  return (
    <span
      title={`Blocked by: ${blockers.map(b => b.title).join(", ")}`}
      data-testid="blocked-badge"
      className="text-[9px] leading-none px-1 py-[2px] rounded-[1px] border border-error/40 text-error whitespace-nowrap"
    >
      ⛔ blocked
    </span>
  );
}
