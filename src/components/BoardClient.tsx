"use client";

import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import type { Task, Sprint, Epic, BoardSettings } from "@/lib/data";
import { setCookie } from "@/lib/cookies";
import { usePersistentFilter } from "@/hooks/usePersistentFilter";
import { collectTags, matchesTag, normalizeTag, parseTagInput } from "@/lib/tags";
import { ASSIGNEE_ME, ASSIGNEE_NONE, assigneeOptions, matchesAssignee, toggleAssigneeFilter } from "@/lib/assignee-filter";
import TaskDetailModal from "@/components/TaskDetailModal";
import TagChips from "@/components/TagChips";
import { ChecklistBadge } from "@/components/TaskBodyView";
import { BlockedBadge } from "@/components/TaskDependencies";
import {
  applyDependencyView, blockedMoveWarning, openBlockersOf,
  type DependencyEdge, type DependencyView,
} from "@/lib/dependencies";
import { bodyWithoutChecklist, checklistProgress } from "@/lib/checklist";
import { matchesDue } from "@/lib/due";
import { useToday } from "@/hooks/useToday";
import DueBadge, { DueFilterSelect } from "@/components/DueBadge";

interface Props {
  initialTasks: Task[];
  sprints: Sprint[];
  epics: Epic[];
  users: string[];
  initialSprint?: string;
  boardSettings?: BoardSettings;
  /** Username of the signed-in user, for the "Me" assignee filter. */
  currentUser?: string;
  /** "Blocked by" edges of all active tasks (⛔ badges, drag warning). */
  dependencies?: DependencyEdge[];
}

const COLUMNS = [
  { id: "todo"        as const, label: "To Do",       dot: "bg-info" },
  { id: "in-progress" as const, label: "In Progress", dot: "bg-primary" },
  { id: "review"      as const, label: "Review",      dot: "bg-warning" },
  { id: "done"        as const, label: "Done",        dot: "bg-success" },
];

// ─── Task Card ────────────────────────────────────────────────

function TaskCard({
  task,
  epicMap,
  onDragStart,
  onOpenDetail,
  showStoryPoints,
  activeTag,
  onTagSelect,
  activeAssignee,
  onAssigneeSelect,
  blockers,
  today,
}: {
  task: Task;
  epicMap: Record<string, Epic>;
  onDragStart: (id: string, status: Task["status"]) => void;
  onOpenDetail: (id: string) => void;
  showStoryPoints: boolean;
  activeTag: string;
  onTagSelect: (tag: string) => void;
  activeAssignee: boolean;
  onAssigneeSelect: (assignee: string) => void;
  /** Open blockers of this task (empty = not blocked). */
  blockers: readonly Task[];
  /** Viewer's local day ("" until mounted). */
  today: string;
}) {
  const epic     = task.epic ? epicMap[task.epic] : null;
  const progress = checklistProgress(task.body);
  const preview  = progress ? bodyWithoutChecklist(task.body) : task.body;

  return (
    <div
      draggable
      data-id={task.id}
      data-status={task.status}
      data-epic={task.epic ?? ""}
      data-assignee={task.assignee ?? ""}
      data-priority={task.priority}
      onDragStart={() => onDragStart(task.id, task.status)}
      className="bg-surface border border-secondary border-l-2 border-l-outline
                 rounded-sm p-2.5 cursor-grab
                 hover:border-l-primary hover:shadow-[0_2px_12px_rgba(0,0,0,0.4)]
                 transition-all duration-100 select-none animate-card-in"
    >
      <div className="flex items-start justify-between gap-1 mb-1.5">
        <span className="text-base leading-snug">{task.title}</span>
        <button
          onClick={e => { e.stopPropagation(); onOpenDetail(task.id); }}
          className="shrink-0 text-dim hover:text-primary text-[10px] mt-0.5
                     transition-colors leading-none bg-transparent border-0 cursor-pointer p-0"
        >
          ⤢
        </button>
      </div>
      {preview && (
        <p className="text-[10px] text-dim leading-relaxed mb-2 line-clamp-2">
          {preview}
        </p>
      )}
      {task.tags.length > 0 && (
        <div className="mb-1.5">
          <TagChips tags={task.tags} activeTag={activeTag} onSelect={onTagSelect} />
        </div>
      )}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className={`prio prio-${task.priority}`} />
        <BlockedBadge blockers={blockers} />
        <ChecklistBadge progress={progress} />
        {showStoryPoints && task.estimate != null && (
          <span className="text-[9px] text-muted bg-overlay border border-divider px-1 rounded-[1px]">
            {task.estimate}pt
          </span>
        )}
        {epic && (
          <span className="text-[9px] truncate max-w-[80px]" style={{ color: epic.color }}>
            {epic.title}
          </span>
        )}
        <span className="ml-auto" />
        <DueBadge task={task} today={today} />
        {task.assignee && (
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onAssigneeSelect(task.assignee!); }}
            title={activeAssignee ? "Show everyone" : `Only tasks of @${task.assignee}`}
            aria-pressed={activeAssignee}
            className={`text-[9px] font-mono bg-transparent border-0 p-0 cursor-pointer
                        transition-colors hover:text-primary
                        ${activeAssignee ? "text-primary" : "text-dim"}`}
          >
            @{task.assignee}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── New Task Modal ────────────────────────────────────────────

function NewTaskModal({
  epics,
  users,
  defaultStatus,
  sprintId,
  onClose,
  onCreated,
}: {
  epics: Epic[];
  users: string[];
  defaultStatus: string;
  /** Sprint currently shown on the board; new tasks join it so they stay visible. */
  sprintId?: string;
  onClose: () => void;
  onCreated: (task: Task) => void;
}) {
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string).trim();
    if (!title) { setError("Please enter a title"); return; }

    const status = (fd.get("status") as string | null) ?? defaultStatus;
    const payload: Record<string, unknown> = {
      title,
      status,
      priority: fd.get("priority") ?? "medium",
      tags:     parseTagInput((fd.get("tags") as string | null) ?? ""),
    };
    // "backlog" means "not planned into a sprint" (see sprint close), so only
    // board statuses join the selected sprint.
    if (sprintId && status !== "backlog") payload.sprint = sprintId;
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
              <label className="field-label">Status</label>
              <select name="status" defaultValue={defaultStatus} className="field-input">
                <option value="todo">To Do</option>
                <option value="in-progress">In Progress</option>
                <option value="review">Review</option>
                <option value="done">Done</option>
                <option value="backlog">Backlog</option>
              </select>
            </div>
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
            <div className="field">
              <label className="field-label">Due</label>
              <input type="date" name="due" className="field-input" />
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

// ─── Main Board Client ─────────────────────────────────────────

export default function BoardClient({
  initialTasks, sprints, epics, users, initialSprint, boardSettings, currentUser, dependencies = [],
}: Props) {
  const showStoryPoints = boardSettings?.showStoryPoints ?? true;
  const showComments    = boardSettings?.showComments    ?? true;
  const [tasks, setTasks]     = useState<Task[]>(initialTasks);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showNew, setShowNew]   = useState(false);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [edges, setEdges]       = useState<DependencyEdge[]>(dependencies);

  // Derived from the current task list, so a blocker dragged to Done frees its tasks at once.
  const tasksById   = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);
  const blockersFor = useCallback((id: string) => openBlockersOf(id, edges, tasksById), [edges, tasksById]);

  // Sprint selection: use server-provided cookie value if still open, fall back to active sprint.
  const [selectedSprint, setSelectedSprint] = useState(() => {
    if (initialSprint) {
      const stored = sprints.find(s => s.id === initialSprint);
      if (stored && stored.status !== "closed") return initialSprint;
    }
    return sprints.find(s => s.status === "active")?.id ?? "";
  });

  const [filterEpic,     setFilterEpic]     = usePersistentFilter("board_filterEpic");
  const [filterPriority, setFilterPriority] = usePersistentFilter("board_filterPriority");
  const [filterTag,      setFilterTag]      = usePersistentFilter("board_filterTag");
  const [filterAssignee, setFilterAssignee] = usePersistentFilter("board_filterAssignee");
  const [filterDue,      setFilterDue]      = usePersistentFilter("board_filterDue");
  const [filterSearch,   setFilterSearch]   = useState("");
  const today = useToday();

  // Stores the dragged task's id and previous status so a failed PATCH can be rolled back
  const dragState = useRef<{ id: string; status: Task["status"] } | null>(null);

  const epicMap = Object.fromEntries(epics.map(e => [e.id, e]));
  const activeSprint = selectedSprint && selectedSprint !== "__none__"
    ? sprints.find(s => s.id === selectedSprint) ?? null
    : null;

  const closedSprintIds = new Set(sprints.filter(s => s.status === "closed").map(s => s.id));

  const boardTasks = selectedSprint === "__none__"
    ? tasks.filter(t => !t.sprint && t.status !== "backlog")
    : selectedSprint
      ? tasks.filter(t => t.sprint === selectedSprint)
      : tasks.filter(t => t.status !== "backlog" && (!t.sprint || !closedSprintIds.has(t.sprint)));

  const allTags = collectTags(boardTasks);
  const assigneeNames = assigneeOptions(users, boardTasks, currentUser, filterAssignee);

  const filteredTasks = boardTasks.filter(t => {
    if (filterEpic     && t.epic     !== filterEpic)     return false;
    if (filterPriority && t.priority !== filterPriority) return false;
    if (!matchesTag(t, filterTag))                     return false;
    if (!matchesAssignee(t, filterAssignee, currentUser)) return false;
    // Until the local day is known (first render) the due filter waits.
    if (today && !matchesDue(t, filterDue, today))      return false;
    if (filterSearch   && !t.title.toLowerCase().includes(filterSearch.toLowerCase())) return false;
    return true;
  });

  // Triggered by AppLayout's keyboard shortcut
  useEffect(() => {
    const h = () => setShowNew(true);
    window.addEventListener("vaultboard:new-task", h);
    return () => window.removeEventListener("vaultboard:new-task", h);
  }, []);

  const handleDragStart = useCallback((id: string, status: Task["status"]) => {
    dragState.current = { id, status };
  }, []);

  const handleDrop = useCallback(async (colId: string) => {
    setDragOver(null);
    const drag = dragState.current;
    if (!drag) return;
    dragState.current = null;

    const { id, status: prevStatus } = drag;
    if (colId === prevStatus) return;

    // Blocked tasks may still move – but starting one deserves a second thought.
    if (colId === "in-progress") {
      const blockers = blockersFor(id);
      const task     = tasksById.get(id);
      if (task && blockers.length > 0 && !confirm(blockedMoveWarning(task.title, blockers))) return;
    }

    setTasks(prev => prev.map(t =>
      t.id === id ? { ...t, status: colId as Task["status"] } : t
    ));

    const res = await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: colId }),
    });

    if (!res.ok) {
      setTasks(prev => prev.map(t =>
        t.id === id ? { ...t, status: prevStatus } : t
      ));
    }
  }, [blockersFor, tasksById]);

  const handleDependenciesChanged = useCallback((taskId: string, view: DependencyView) => {
    setEdges(prev => applyDependencyView(prev, taskId, view));
  }, []);

  const handleTaskSaved = useCallback((updated: Task) => {
    setTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
  }, []);

  const handleTaskCreated = useCallback((task: Task) => {
    setTasks(prev => [task, ...prev]);
  }, []);

  const hasFilter = filterEpic || filterPriority || filterTag || filterAssignee || filterDue || filterSearch;

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3
                      border-b border-secondary bg-surface shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-md font-semibold tracking-tight">Board</h1>
          {activeSprint && (
            <span className="text-xs text-muted">
              {activeSprint.startDate} → {activeSprint.endDate}
            </span>
          )}
        </div>
        <button className="btn-ghost" onClick={() => setShowNew(true)}>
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
          value={selectedSprint}
          onChange={e => { setSelectedSprint(e.target.value); setCookie("board_selectedSprint", e.target.value); }}
          className="field-input py-1 text-2xs w-40"
        >
          <option value="">All tasks</option>
          <option value="__none__">— Kein Sprint —</option>
          {sprints.filter(s => s.status !== "closed").map(s => (
            <option key={s.id} value={s.id}>
              {s.title}{s.status === "active" ? " ●" : ""}
            </option>
          ))}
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
        <input
          type="text"
          value={filterSearch}
          onChange={e => setFilterSearch(e.target.value)}
          placeholder="Search…"
          className="field-input py-1 text-2xs w-36"
        />
        {hasFilter && (
          <button
            className="btn-ghost py-1 text-2xs"
            onClick={() => { setFilterEpic(""); setFilterPriority(""); setFilterTag(""); setFilterAssignee(""); setFilterDue(""); setFilterSearch(""); }}
          >
            ✕ Reset
          </button>
        )}
        <span className="ml-auto text-dim text-2xs">
          <kbd className="bg-surface border border-secondary px-1 rounded-[2px]">n</kbd> New Task
        </span>
      </div>

      {/* Columns */}
      <div className="flex overflow-x-auto snap-x snap-mandatory
                      md:grid md:grid-cols-4 md:snap-none md:flex-1 md:overflow-hidden
                      gap-px bg-divider pb-4 md:pb-0">
        {COLUMNS.map(col => {
          const colTasks = filteredTasks.filter(t => t.status === col.id);
          const isOver   = dragOver === col.id;
          return (
            <div
              key={col.id}
              data-col={col.id}
              onDragOver={e => { e.preventDefault(); setDragOver(col.id); }}
              onDragLeave={e => {
                if (!(e.currentTarget as Element).contains(e.relatedTarget as Node)) {
                  setDragOver(null);
                }
              }}
              onDrop={() => handleDrop(col.id)}
              className={[
                "flex flex-col min-w-[260px] md:min-w-0 snap-start",
                "bg-background p-2 overflow-y-auto",
                "transition-colors duration-100",
                isOver ? "bg-accent" : "",
              ].join(" ")}
            >
              <div className="flex items-center gap-1.5 px-1 py-2 shrink-0">
                <div className={`w-1.5 h-1.5 rounded-full ${col.dot}`} />
                <span className="label">{col.label}</span>
                <span className="text-xs text-muted ml-auto">{colTasks.length}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {colTasks.map(task => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    epicMap={epicMap}
                    onDragStart={handleDragStart}
                    onOpenDetail={setDetailId}
                    showStoryPoints={showStoryPoints}
                    activeTag={filterTag}
                    onTagSelect={setFilterTag}
                    activeAssignee={!!filterAssignee && matchesAssignee(task, filterAssignee, currentUser)}
                    onAssigneeSelect={a => setFilterAssignee(toggleAssigneeFilter(filterAssignee, a, currentUser))}
                    blockers={blockersFor(task.id)}
                    today={today}
                  />
                ))}
                {isOver && (
                  <div className="h-12 border border-dashed border-primary/40 rounded-sm" />
                )}
              </div>
            </div>
          );
        })}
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
          showComments={showComments}
          showStoryPoints={showStoryPoints}
        />
      )}

      {showNew && (
        <NewTaskModal
          epics={epics}
          users={users}
          defaultStatus="todo"
          sprintId={activeSprint?.id}
          onClose={() => setShowNew(false)}
          onCreated={handleTaskCreated}
        />
      )}
    </div>
  );
}
