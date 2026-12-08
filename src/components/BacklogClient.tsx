"use client";

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import type { Task, Sprint, Epic, BoardSettings, Priority } from "@/lib/data";
import type { SprintReport } from "@/lib/sprint-report";
import { computeVelocity } from "@/lib/velocity";
import { matchesSprintFilter, plannableSprints, plannedPoints, NO_SPRINT } from "@/lib/backlog-plan";
import { pruneSelected, selectionState, toggleSelected } from "@/lib/bulk-plan";
import { applyBulkEdit, type BulkEditPatch } from "@/lib/bulk-edit";
import { PRIORITIES } from "@/lib/validation";
import { usePersistentFilter } from "@/hooks/usePersistentFilter";
import { ASSIGNEE_ME, ASSIGNEE_NONE, assigneeOptions, matchesAssignee, toggleAssigneeFilter } from "@/lib/assignee-filter";
import { matchesDue } from "@/lib/due";
import { useToday } from "@/hooks/useToday";
import DueBadge, { DueFilterSelect } from "@/components/DueBadge";
import { collectTags, matchesTag, normalizeTag, parseTagInput } from "@/lib/tags";
import TaskDetailModal from "@/components/TaskDetailModal";
import TagChips from "@/components/TagChips";
import { ChecklistBadge } from "@/components/TaskBodyView";
import { checklistProgress } from "@/lib/checklist";
import { BlockedBadge } from "@/components/TaskDependencies";
import { applyDependencyView, openBlockersOf, type DependencyEdge, type DependencyView } from "@/lib/dependencies";
import PlanningHintLine from "@/components/PlanningHintLine";

interface Props {
  initialTasks: Task[];
  sprints: Sprint[];
  epics: Epic[];
  users: string[];
  boardSettings?: BoardSettings;
  reports?: Record<string, SprintReport>;
  /** Admin or `canDelete`: shows "Archive" in the bulk bar. */
  canArchive?: boolean;
  /** Username of the signed-in user, for the "Me" assignee filter. */
  currentUser?: string;
  /** "Blocked by" edges of all active tasks (⛔ badges). */
  dependencies?: DependencyEdge[];
}

// ─── New Task Modal ────────────────────────────────────────────

function NewTaskModal({
  epics,
  users,
  onClose,
  onCreated,
}: {
  epics: Epic[];
  users: string[];
  onClose: () => void;
  onCreated: (task: Task) => void;
}) {
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string).trim();
    if (!title) { setError("Please enter a title"); return; }

    const payload: Record<string, unknown> = {
      title,
      status:   "backlog",
      priority: fd.get("priority") ?? "medium",
      tags:     parseTagInput((fd.get("tags") as string | null) ?? ""),
    };
    if (fd.get("epic"))     payload.epic     = fd.get("epic");
    if (fd.get("assignee")) payload.assignee = fd.get("assignee");
    if (fd.get("estimate")) payload.estimate = Number(fd.get("estimate"));
    if (fd.get("due"))      payload.due      = fd.get("due");

    const res  = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const task = await res.json();
    if (!res.ok) { setError(task.error ?? "Error"); return; }

    onCreated(task);
    onClose();
  };

  return (
    <div
      className="modal-overlay"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal">
        <div className="modal-header">
          <span className="label">New Task</span>
          <button
            onClick={onClose}
            className="text-muted hover:text-ink text-sm cursor-pointer
                       bg-transparent border-0 p-1 leading-none"
          >
            ✕
          </button>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="field">
            <label className="field-label">Title *</label>
            <input
              type="text" name="title" className="field-input"
              placeholder="What needs to be done?" autoFocus
            />
          </div>
          <div className="flex gap-2">
            <div className="field">
              <label className="field-label">Priority</label>
              <select name="priority" defaultValue="medium" className="field-input">
                <option value="medium">Medium</option>
                <option value="low">Low</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Points</label>
              <input
                type="number" name="estimate" className="field-input"
                placeholder="—" min="1" max="99"
              />
            </div>
            <div className="field">
              <label className="field-label">Due</label>
              <input type="date" name="due" className="field-input" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="field">
              <label className="field-label">Epic</label>
              <select name="epic" className="field-input">
                <option value="">— no epic —</option>
                {epics.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Assignee</label>
              <select name="assignee" className="field-input">
                <option value="">— unassigned —</option>
                {users.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label className="field-label">Tags</label>
            <input
              type="text" name="tags" className="field-input"
              placeholder="e.g. ui, bug"
            />
          </div>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-footer">
            <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
            <button type="submit" className="btn-primary">Create Task</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Main Backlog Client ───────────────────────────────────────

/** Option value for "clear this field" in the bulk selects. Usernames are trimmed, so a leading space never collides. */
const CLEAR = " clear";
const PRIORITY_LABEL: Record<Priority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

export default function BacklogClient({
  initialTasks, sprints, epics, users, boardSettings, reports, canArchive = false, currentUser, dependencies = [],
}: Props) {
  const showStoryPoints = boardSettings?.showStoryPoints ?? true;
  const [tasks, setTasks]       = useState<Task[]>(initialTasks);
  const [edges, setEdges]       = useState<DependencyEdge[]>(dependencies);
  const tasksById = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);
  const handleDependenciesChanged = useCallback((taskId: string, view: DependencyView) => {
    setEdges(prev => applyDependencyView(prev, taskId, view));
  }, []);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showNew, setShowNew]   = useState(false);
  const [planError, setPlanError] = useState("");
  const [selected, setSelected]   = useState<ReadonlySet<string>>(() => new Set());
  const [bulkBusy, setBulkBusy]   = useState(false);
  const [bulkTag, setBulkTag]     = useState("");
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [filterEpic,     setFilterEpic]     = usePersistentFilter("backlog_filterEpic");
  const [filterPriority, setFilterPriority] = usePersistentFilter("backlog_filterPriority");
  const [filterTag,      setFilterTag]      = usePersistentFilter("backlog_filterTag");
  const [filterSprint,   setFilterSprint]   = usePersistentFilter("backlog_filterSprint");
  const [filterAssignee, setFilterAssignee] = usePersistentFilter("backlog_filterAssignee");
  const [filterDue,      setFilterDue]      = usePersistentFilter("backlog_filterDue");
  const today = useToday();

  const epicMap   = Object.fromEntries(epics.map(e => [e.id, e]));
  const sprintMap = Object.fromEntries(sprints.map(s => [s.id, s]));
  const plannable = useMemo(() => plannableSprints(sprints), [sprints]);
  const velocity  = useMemo(() => computeVelocity(Object.values(reports ?? {})), [reports]);

  // A persisted filter may point at a sprint that was closed/deleted meanwhile.
  const selectedSprint = filterSprint && filterSprint !== NO_SPRINT ? sprintMap[filterSprint] : undefined;

  const backlogTasks  = tasks.filter(t => t.status === "backlog");
  const allTags       = collectTags(backlogTasks);
  const assigneeNames = assigneeOptions(users, backlogTasks, currentUser, filterAssignee);

  const filteredTasks = tasks.filter(t => {
    if (t.status !== "backlog")                    return false;
    if (filterEpic     && t.epic     !== filterEpic)     return false;
    if (filterPriority && t.priority !== filterPriority) return false;
    if (!matchesTag(t, filterTag))                     return false;
    if (!matchesSprintFilter(t, filterSprint))         return false;
    if (!matchesAssignee(t, filterAssignee, currentUser)) return false;
    if (today && !matchesDue(t, filterDue, today))      return false;
    return true;
  });

  // Selection only ever covers visible rows: drop ids hidden by a filter
  // change or tasks that left the backlog.
  const visibleIds = filteredTasks.map(t => t.id);
  const visibleKey = visibleIds.join("\n");
  useEffect(() => {
    setSelected(prev => pruneSelected(prev, visibleKey ? visibleKey.split("\n") : []));
  }, [visibleKey]);

  const selState = selectionState(selected, visibleIds);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selState === "some";
  }, [selState]);
  const selectedPoints = filteredTasks.reduce((sum, t) => sum + (selected.has(t.id) ? t.estimate ?? 0 : 0), 0);
  // Tags carried by at least one selected task – the "Remove tag…" options.
  const selectedTags   = collectTags(filteredTasks.filter(t => selected.has(t.id)));

  const handleTaskSaved = useCallback((updated: Task) => {
    setTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
  }, []);

  const handleTaskCreated = useCallback((task: Task) => {
    setTasks(prev => [task, ...prev]);
  }, []);

  // Quick planning: move a backlog task into a sprint (or out of it) without
  // opening the dialog. Optimistic; rolled back if the server refuses.
  const handlePlan = useCallback(async (task: Task, sprintId: string) => {
    const next = sprintId || undefined;
    if (next === task.sprint) return;
    setPlanError("");
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, sprint: next } : t));

    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      // null (not undefined) clears the sprint – see CLAUDE.md
      body: JSON.stringify({ sprint: sprintId || null }),
    }).catch(() => null);

    if (res?.ok) {
      const updated: Task = await res.json();
      setTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
      return;
    }
    const json = res ? await res.json().catch(() => ({})) : {};
    setPlanError(`Could not plan "${task.title}": ${json.error ?? "network error"}`);
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, sprint: task.sprint } : t));
  }, []);

  // Bulk planning: all selected tasks into one sprint (or out of it) in a
  // single all-or-nothing request. Optimistic; rolled back on failure.
  const handleBulkPlan = useCallback(async (sprintId: string) => {
    const ids = [...selected];
    if (ids.length === 0) return;
    const next = sprintId || undefined;
    const previous = new Map(tasks.filter(t => selected.has(t.id)).map(t => [t.id, t.sprint]));
    setPlanError("");
    setBulkBusy(true);
    setTasks(prev => prev.map(t => previous.has(t.id) ? { ...t, sprint: next } : t));

    const res = await fetch("/api/tasks/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, sprint: sprintId || null }),
    }).catch(() => null);
    setBulkBusy(false);

    if (res?.ok) {
      const json: { tasks: Task[] } = await res.json();
      const byId = new Map(json.tasks.map(t => [t.id, t]));
      setTasks(prev => prev.map(t => byId.get(t.id) ?? t));
      setSelected(new Set());
      return;
    }
    const json = res ? await res.json().catch(() => ({})) : {};
    setPlanError(`Could not plan ${ids.length} task${ids.length === 1 ? "" : "s"}: ${json.error ?? "network error"}`);
    setTasks(prev => prev.map(t => previous.has(t.id) ? { ...t, sprint: previous.get(t.id) } : t));
  }, [selected, tasks]);

  // Bulk edit: priority, assignee or epic of all selected tasks in one
  // all-or-nothing request. Optimistic; rolled back on failure.
  const handleBulkEdit = useCallback(async (set: BulkEditPatch) => {
    const ids = [...selected];
    if (ids.length === 0) return;
    const previous = new Map(tasks.filter(t => selected.has(t.id)).map(t => [t.id, t]));
    setPlanError("");
    setBulkBusy(true);
    setTasks(prev => prev.map(t => previous.has(t.id) ? applyBulkEdit(t, set) : t));

    const res = await fetch("/api/tasks/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, set }),
    }).catch(() => null);
    setBulkBusy(false);

    if (res?.ok) {
      const json: { tasks: Task[] } = await res.json();
      const byId = new Map(json.tasks.map(t => [t.id, t]));
      setTasks(prev => prev.map(t => byId.get(t.id) ?? t));
      setSelected(new Set());
      return;
    }
    const json = res ? await res.json().catch(() => ({})) : {};
    setPlanError(`Could not update ${ids.length} task${ids.length === 1 ? "" : "s"}: ${json.error ?? "network error"}`);
    setTasks(prev => prev.map(t => previous.get(t.id) ?? t));
  }, [selected, tasks]);

  const handleBulkAddTag = useCallback(() => {
    const add = parseTagInput(bulkTag);
    if (add.length === 0) return;
    setBulkTag("");
    handleBulkEdit({ addTags: add });
  }, [bulkTag, handleBulkEdit]);

  // Bulk archive (admin / canDelete). Removed optimistically, put back on failure.
  const handleBulkArchive = useCallback(async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (!confirm(`Archive ${ids.length} task${ids.length === 1 ? "" : "s"}? They can be restored from the Archive page.`)) return;
    const removed = tasks.filter(t => selected.has(t.id));
    setPlanError("");
    setBulkBusy(true);
    setTasks(prev => prev.filter(t => !selected.has(t.id)));

    const res = await fetch("/api/tasks/archive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
    setBulkBusy(false);

    if (res?.ok) {
      setSelected(new Set());
      return;
    }
    const json = res ? await res.json().catch(() => ({})) : {};
    setPlanError(`Could not archive ${ids.length} task${ids.length === 1 ? "" : "s"}: ${json.error ?? "network error"}`);
    // Put them back where they were (order of the original list).
    const order = new Map(tasks.map((t, i) => [t.id, i]));
    setTasks(prev => [...prev, ...removed].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)));
  }, [selected, tasks]);

  // Triggered by AppLayout's keyboard shortcut
  useEffect(() => {
    const h = () => setShowNew(true);
    window.addEventListener("vaultboard:new-task", h);
    return () => window.removeEventListener("vaultboard:new-task", h);
  }, []);

  const hasFilter = filterEpic || filterPriority || filterTag || filterSprint || filterAssignee || filterDue;

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3
                      border-b border-secondary bg-surface shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-md font-semibold tracking-tight">Backlog</h1>
          <span className="text-xs text-muted">{filteredTasks.length} tasks</span>
        </div>
        <button className="btn-primary" onClick={() => setShowNew(true)}>
          + Task
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-2 px-5 py-2 border-b border-secondary
                      bg-background shrink-0 overflow-x-auto scrollbar-none">
        <span className="text-2xs text-dim mr-1">Filter</span>
        <select
          value={filterEpic}
          onChange={e => setFilterEpic(e.target.value)}
          className="field-input py-1 text-2xs w-32"
        >
          <option value="">All Epics</option>
          {epics.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
        <select
          value={filterPriority}
          onChange={e => setFilterPriority(e.target.value)}
          className="field-input py-1 text-2xs w-28"
        >
          <option value="">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        {(allTags.length > 0 || filterTag) && (
          <select
            value={filterTag}
            onChange={e => setFilterTag(e.target.value)}
            className="field-input py-1 text-2xs w-28"
            aria-label="Filter by tag"
          >
            <option value="">All Tags</option>
            {allTags.map(tag => <option key={tag} value={tag}>#{tag}</option>)}
            {filterTag && !allTags.some(t => normalizeTag(t) === normalizeTag(filterTag)) && (
              <option value={filterTag}>#{filterTag}</option>
            )}
          </select>
        )}
        <select
          value={filterSprint}
          onChange={e => setFilterSprint(e.target.value)}
          className="field-input py-1 text-2xs w-32"
          aria-label="Filter by sprint"
        >
          <option value="">All Sprints</option>
          <option value={NO_SPRINT}>No sprint</option>
          {plannable.map(s => (
            <option key={s.id} value={s.id}>{s.title}{s.status === "active" ? " ●" : ""}</option>
          ))}
          {selectedSprint && selectedSprint.status === "closed" && (
            <option value={selectedSprint.id}>{selectedSprint.title} (closed)</option>
          )}
        </select>
        <select
          value={filterAssignee}
          onChange={e => setFilterAssignee(e.target.value)}
          className="field-input py-1 text-2xs w-32"
          aria-label="Filter by assignee"
        >
          <option value="">All Assignees</option>
          {currentUser && <option value={ASSIGNEE_ME}>Me (@{currentUser})</option>}
          <option value={ASSIGNEE_NONE}>Unassigned</option>
          {assigneeNames.map(u => <option key={u} value={u}>@{u}</option>)}
        </select>
        <DueFilterSelect value={filterDue} onChange={setFilterDue} />
        {hasFilter && (
          <button
            className="btn-ghost py-1 text-2xs"
            onClick={() => { setFilterEpic(""); setFilterPriority(""); setFilterTag(""); setFilterSprint(""); setFilterAssignee(""); setFilterDue(""); }}
          >
            ✕ Reset
          </button>
        )}
        <span className="ml-auto text-dim text-2xs">
          <kbd className="bg-surface border border-secondary px-1 rounded-[2px]">n</kbd> New Task
        </span>
      </div>

      {/* Planning hint for the filtered sprint: all its tasks, not only the backlog ones */}
      {selectedSprint && selectedSprint.status !== "closed" && showStoryPoints && (
        <div className="flex items-center gap-2 px-5 py-1.5 border-b border-secondary bg-surface shrink-0 text-2xs">
          <span className="text-dim">{selectedSprint.title}</span>
          {velocity.entries.length > 0
            ? <PlanningHintLine planned={plannedPoints(tasks, selectedSprint.id)} velocity={velocity} />
            : <span className="text-muted">Planned {plannedPoints(tasks, selectedSprint.id)} pts · no velocity yet</span>}
        </div>
      )}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-5 py-1.5 border-b border-secondary bg-surface shrink-0 text-2xs">
          <span className="text-ink whitespace-nowrap">{selected.size} selected</span>
          {showStoryPoints && <span className="text-muted whitespace-nowrap">· {selectedPoints} pts</span>}
          <select
            value=""
            disabled={bulkBusy}
            onChange={e => handleBulkPlan(e.target.value === NO_SPRINT ? "" : e.target.value)}
            className="field-input py-0.5 text-2xs w-40 min-w-0 ml-1"
            aria-label="Plan selected tasks into sprint"
          >
            <option value="" disabled>Plan into sprint…</option>
            {plannable.map(s => (
              <option key={s.id} value={s.id}>{s.title}{s.status === "active" ? " ●" : ""}</option>
            ))}
            <option value={NO_SPRINT}>— remove from sprint —</option>
          </select>
          <select
            value=""
            disabled={bulkBusy}
            onChange={e => handleBulkEdit({ priority: e.target.value as Priority })}
            className="field-input py-0.5 text-2xs w-28 min-w-0"
            aria-label="Set priority of selected tasks"
          >
            <option value="" disabled>Priority…</option>
            {PRIORITIES.map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <select
            value=""
            disabled={bulkBusy}
            onChange={e => handleBulkEdit({ assignee: e.target.value === CLEAR ? null : e.target.value })}
            className="field-input py-0.5 text-2xs w-32 min-w-0"
            aria-label="Assign selected tasks"
          >
            <option value="" disabled>Assignee…</option>
            {users.map(u => <option key={u} value={u}>{u}</option>)}
            <option value={CLEAR}>— unassign —</option>
          </select>
          <select
            value=""
            disabled={bulkBusy}
            onChange={e => handleBulkEdit({ epic: e.target.value === CLEAR ? null : e.target.value })}
            className="field-input py-0.5 text-2xs w-32 min-w-0"
            aria-label="Set epic of selected tasks"
          >
            <option value="" disabled>Epic…</option>
            {epics.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
            <option value={CLEAR}>— no epic —</option>
          </select>
          <form
            className="flex items-center gap-1"
            onSubmit={e => { e.preventDefault(); handleBulkAddTag(); }}
          >
            <input
              value={bulkTag}
              disabled={bulkBusy}
              onChange={e => setBulkTag(e.target.value)}
              placeholder="+ tag"
              className="field-input py-0.5 text-2xs w-24 min-w-0"
              aria-label="Add tag to selected tasks"
            />
          </form>
          {selectedTags.length > 0 && (
            <select
              value=""
              disabled={bulkBusy}
              onChange={e => handleBulkEdit({ removeTags: [e.target.value] })}
              className="field-input py-0.5 text-2xs w-32 min-w-0"
              aria-label="Remove tag from selected tasks"
            >
              <option value="" disabled>Remove tag…</option>
              {selectedTags.map(t => <option key={t} value={t}>#{t}</option>)}
            </select>
          )}
          {canArchive && (
            <button
              className="btn-danger py-0.5 text-2xs whitespace-nowrap"
              disabled={bulkBusy}
              onClick={handleBulkArchive}
            >
              Archive
            </button>
          )}
          <button className="btn-ghost py-0.5 text-2xs ml-auto whitespace-nowrap" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}
      {planError && (
        <div className="flex items-center justify-between px-5 py-1.5 border-b border-secondary shrink-0">
          <span className="form-error">{planError}</span>
          <button className="btn-ghost py-0.5 text-2xs" onClick={() => setPlanError("")}>✕</button>
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-y-auto">
        {filteredTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <div className="text-3xl opacity-20">≡</div>
            <p className="text-xs text-muted">Backlog is empty.</p>
            <button className="btn-ghost" onClick={() => setShowNew(true)}>
              + Create Task
            </button>
          </div>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-secondary bg-surface sticky top-0">
                <th className="pl-5 pr-1 py-2 w-px">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={selState === "all"}
                    onChange={() => setSelected(selState === "all" ? new Set() : new Set(visibleIds))}
                    aria-label="Select all visible tasks"
                    className="cursor-pointer align-middle"
                  />
                </th>
                <th className="label text-left px-3 py-2 font-normal w-full">Title</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap">Prio</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden sm:table-cell">Epic</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden sm:table-cell">Sprint</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden md:table-cell">Assignee</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden md:table-cell">Points</th>
                <th className="label text-left px-3 py-2 font-normal whitespace-nowrap hidden md:table-cell">Due</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {filteredTasks.map(task => {
                const epic = task.epic ? epicMap[task.epic] : null;
                const isSelected = selected.has(task.id);
                return (
                  <tr
                    key={task.id}
                    className={`border-b border-secondary hover:bg-surface
                               transition-colors duration-75 cursor-pointer${isSelected ? " bg-surface" : ""}`}
                    onClick={() => setDetailId(task.id)}
                  >
                    <td className="pl-5 pr-1 py-2.5" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => setSelected(prev => toggleSelected(prev, task.id))}
                        aria-label={`Select ${task.title}`}
                        className="cursor-pointer align-middle"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-base">{task.title}</span>
                        <BlockedBadge blockers={openBlockersOf(task.id, edges, tasksById)} />
                        <ChecklistBadge progress={checklistProgress(task.body)} />
                        <TagChips tags={task.tags} activeTag={filterTag} onSelect={setFilterTag} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`prio prio-${task.priority}`} />
                    </td>
                    <td className="px-3 py-2.5 hidden sm:table-cell">
                      {epic ? (
                        <span className="text-2xs" style={{ color: epic.color }}>{epic.title}</span>
                      ) : (
                        <span className="text-dim text-2xs">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 hidden sm:table-cell" onClick={e => e.stopPropagation()}>
                      <select
                        value={task.sprint ?? ""}
                        onChange={e => handlePlan(task, e.target.value)}
                        className="field-input py-0.5 text-2xs w-28"
                        aria-label={`Sprint for ${task.title}`}
                      >
                        <option value="">—</option>
                        {plannable.map(s => (
                          <option key={s.id} value={s.id}>{s.title}{s.status === "active" ? " ●" : ""}</option>
                        ))}
                        {task.sprint && !plannable.some(s => s.id === task.sprint) && (
                          <option value={task.sprint}>
                            {sprintMap[task.sprint]?.title ?? task.sprint}
                            {sprintMap[task.sprint]?.status === "closed" ? " (closed)" : ""}
                          </option>
                        )}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 hidden md:table-cell">
                      {task.assignee
                        ? (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); setFilterAssignee(toggleAssigneeFilter(filterAssignee, task.assignee!, currentUser)); }}
                            title={`Only tasks of @${task.assignee} (click again for everyone)`}
                            className={`text-2xs bg-transparent border-0 p-0 cursor-pointer transition-colors hover:text-primary
                                        ${filterAssignee && matchesAssignee(task, filterAssignee, currentUser) ? "text-primary" : "text-muted"}`}
                          >
                            @{task.assignee}
                          </button>
                        )
                        : <span className="text-dim text-2xs">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-2xs text-muted hidden md:table-cell">
                      {task.estimate ? `${task.estimate}pt` : <span className="text-dim">—</span>}
                    </td>
                    <td className="px-3 py-2.5 hidden md:table-cell">
                      {task.due ? (
                        <DueBadge task={task} today={today} size="sm" />
                      ) : (
                        <span className="text-dim text-2xs">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        onClick={e => { e.stopPropagation(); setDetailId(task.id); }}
                        className="text-dim hover:text-primary text-[10px]
                                   bg-transparent border-0 cursor-pointer p-0 transition-colors"
                      >
                        ⤢
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {detailId && (
        <TaskDetailModal
          key={detailId}
          taskId={detailId}
          sprints={sprints}
          epics={epics}
          users={users}
          onClose={() => setDetailId(null)}
          onOpenTask={setDetailId}
          onDependenciesChanged={handleDependenciesChanged}
          onSaved={handleTaskSaved}
        />
      )}

      {showNew && (
        <NewTaskModal
          epics={epics}
          users={users}
          onClose={() => setShowNew(false)}
          onCreated={handleTaskCreated}
        />
      )}
    </div>
  );
}
