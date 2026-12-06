"use client";

import { useEffect, useRef, useState } from "react";
import type { Task, Sprint, Epic } from "@/lib/data";
import { matchesArchiveQuery, restoreSummary } from "@/lib/archive";
import { pruneSelected, selectionState, toggleSelected } from "@/lib/bulk-plan";
import TagChips from "@/components/TagChips";

interface Props {
  initialTasks: Task[];
  sprints: Sprint[];
  epics: Epic[];
  canRestore: boolean;
}

const STATUS_LABEL: Record<Task["status"], string> = {
  backlog:       "Backlog",
  todo:          "To Do",
  "in-progress": "In Progress",
  review:        "Review",
  done:          "Done",
};

export default function ArchiveClient({ initialTasks, sprints, epics, canRestore }: Props) {
  const [tasks, setTasks]     = useState<Task[]>(initialTasks);
  const [query, setQuery]     = useState("");
  const [busyId, setBusyId]   = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const sprintMap = Object.fromEntries(sprints.map(s => [s.id, s]));
  const epicMap   = Object.fromEntries(epics.map(e => [e.id, e]));
  const visible   = tasks.filter(t => matchesArchiveQuery(t, query));

  // Selection only covers visible rows: drop ids hidden by the search or
  // already restored.
  const visibleIds = visible.map(t => t.id);
  const visibleKey = visibleIds.join("\n");
  useEffect(() => {
    setSelected(prev => pruneSelected(prev, visibleKey ? visibleKey.split("\n") : []));
  }, [visibleKey]);

  const selState = selectionState(selected, visibleIds);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selState === "some";
  }, [selState]);
  const busy = busyId !== null || bulkBusy;

  // Restore all selected tasks in one request (all-or-nothing on the server).
  const restoreSelected = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBulkBusy(true);
    setMessage(null);
    try {
      const res  = await fetch("/api/tasks/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (!res?.ok) {
        setMessage({
          kind: "error",
          text: `Could not restore ${ids.length} task${ids.length === 1 ? "" : "s"}: ${data.error ?? "network error"}`,
        });
        return;
      }
      const done = new Set(ids);
      setTasks(prev => prev.filter(t => !done.has(t.id)));
      setSelected(new Set());
      setMessage({ kind: "ok", text: restoreSummary(data.restored ?? ids.length, data.toBacklog ?? 0) });
    } finally {
      setBulkBusy(false);
    }
  };

  const restore = async (task: Task) => {
    setBusyId(task.id);
    setMessage(null);
    try {
      const res  = await fetch(`/api/tasks/${task.id}/restore`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ kind: "error", text: data.error ?? "Restore failed" });
        return;
      }
      const restored = data as Task;
      setTasks(prev => prev.filter(t => t.id !== task.id));
      const where = restored.status === "backlog"
        ? "the backlog"
        : restored.sprint && sprintMap[restored.sprint]
          ? `the board (${sprintMap[restored.sprint].title})`
          : "the board";
      setMessage({ kind: "ok", text: `“${restored.title}” restored to ${where}.` });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3
                      border-b border-secondary bg-surface shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-md font-semibold tracking-tight">Archive</h1>
          <span className="text-xs text-muted">{tasks.length} tasks</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-2 px-5 py-2 border-b border-secondary bg-background shrink-0">
        <span className="text-2xs text-dim mr-1">Filter</span>
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Title, #tag, @user…"
          className="field-input py-1 text-2xs w-56"
          aria-label="Search archived tasks"
        />
        {query && (
          <button className="btn-ghost py-1 text-2xs" onClick={() => setQuery("")}>✕ Reset</button>
        )}
        <span className="ml-auto text-dim text-2xs hidden sm:inline">
          Archived tasks and done tasks of closed sprints
        </span>
      </div>

      {canRestore && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-5 py-1.5 border-b border-secondary bg-surface shrink-0 text-2xs">
          <span className="text-ink whitespace-nowrap">{selected.size} selected</span>
          <button
            className="btn-ghost py-0.5 text-2xs whitespace-nowrap ml-1"
            disabled={busy}
            onClick={restoreSelected}
            title="Tasks of closed sprints go back to the backlog"
          >
            {bulkBusy ? "…" : "↺ Restore selected"}
          </button>
          <button className="btn-ghost py-0.5 text-2xs ml-auto whitespace-nowrap" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      {message && (
        <div
          role="status"
          className={`px-5 py-2 text-2xs border-b border-secondary ${
            message.kind === "ok" ? "text-success" : "text-error"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <div className="text-3xl opacity-20">▤</div>
            <p className="text-xs text-muted">
              {tasks.length === 0 ? "Archive is empty." : "No archived task matches the filter."}
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-secondary bg-surface sticky top-0">
                {canRestore && (
                  <th className="pl-5 pr-1 py-2 w-px">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={selState === "all"}
                      onChange={() => setSelected(selState === "all" ? new Set() : new Set(visibleIds))}
                      aria-label="Select all visible archived tasks"
                      className="cursor-pointer align-middle"
                    />
                  </th>
                )}
                <th className={`label text-left ${canRestore ? "px-3" : "px-5"} py-2 font-normal w-full`}>Title</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden sm:table-cell">Status</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden md:table-cell">Sprint</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden md:table-cell">Epic</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden sm:table-cell">Archived</th>
                {canRestore && <th className="px-3 py-2"></th>}
              </tr>
            </thead>
            <tbody>
              {visible.map(task => {
                const epic   = task.epic   ? epicMap[task.epic]     : null;
                const sprint = task.sprint ? sprintMap[task.sprint] : null;
                const isSelected = selected.has(task.id);
                return (
                  <tr
                    key={task.id}
                    className={`border-b border-secondary hover:bg-surface transition-colors duration-75${isSelected ? " bg-surface" : ""}`}
                  >
                    {canRestore && (
                      <td className="pl-5 pr-1 py-2.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => setSelected(prev => toggleSelected(prev, task.id))}
                          aria-label={`Select ${task.title}`}
                          className="cursor-pointer align-middle"
                        />
                      </td>
                    )}
                    <td className={`${canRestore ? "px-3" : "px-5"} py-2.5`}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`prio prio-${task.priority}`} />
                        <span className="text-base text-muted">{task.title}</span>
                        <TagChips tags={task.tags} onSelect={tag => setQuery(tag ? `#${tag}` : "")} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-2xs text-muted whitespace-nowrap hidden sm:table-cell">
                      {STATUS_LABEL[task.status] ?? task.status}
                    </td>
                    <td className="px-3 py-2.5 text-2xs whitespace-nowrap hidden md:table-cell">
                      {sprint
                        ? <span className="text-muted">{sprint.title}{sprint.status === "closed" ? " (closed)" : ""}</span>
                        : <span className="text-dim">—</span>}
                    </td>
                    <td className="px-3 py-2.5 hidden md:table-cell">
                      {epic
                        ? <span className="text-2xs" style={{ color: epic.color }}>{epic.title}</span>
                        : <span className="text-dim text-2xs">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-2xs text-dim whitespace-nowrap hidden sm:table-cell">
                      {task.updated.slice(0, 10)}
                    </td>
                    {canRestore && (
                      <td className="px-3 py-2.5">
                        <button
                          className="btn-ghost py-1 text-2xs whitespace-nowrap"
                          disabled={busy}
                          onClick={() => restore(task)}
                          title={sprint?.status === "closed"
                            ? "Sprint is closed – the task goes back to the backlog"
                            : "Restore to where it was"}
                        >
                          {busyId === task.id ? "…" : "↺ Restore"}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
