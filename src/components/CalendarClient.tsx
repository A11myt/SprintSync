"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Task, Sprint, Epic, BoardSettings } from "@/lib/data";
import { usePersistentFilter } from "@/hooks/usePersistentFilter";
import { useToday } from "@/hooks/useToday";
import { ASSIGNEE_ME, ASSIGNEE_NONE, assigneeOptions, matchesAssignee } from "@/lib/assignee-filter";
import { addMonths, monthGrid, monthOf, overdueTasks, sprintSpans, tasksByDay, undatedTasks } from "@/lib/calendar";
import { dueState } from "@/lib/due";
import TaskDetailModal from "@/components/TaskDetailModal";
import CalendarSubscribe from "@/components/CalendarSubscribe";

interface Props {
  initialTasks:   Task[];
  sprints:        Sprint[];
  epics:          Epic[];
  users:          string[];
  boardSettings?: BoardSettings;
  /** "YYYY-MM" from ?month=…; defaults to the viewer's current month. */
  initialMonth?:  string;
  currentUser?:   string;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Task chips per day before "+N more". */
const MAX_PER_DAY = 4;
/** Scope value for the "no due date" list: all open tasks instead of one sprint. */
const UNDATED_ALL = "__all__";

const SPRINT_CLASS: Record<string, string> = {
  active:  "bg-primary/25 text-ink border-primary/60",
  planned: "bg-info/15 text-muted border-info/40",
  closed:  "bg-overlay text-dim border-divider",
};

function monthTitle(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
}

// ─── Task chip ─────────────────────────────────────────────────

function TaskChip({ task, today, epic, onOpen, onDragStart }: {
  task: Task; today: string; epic?: Epic; onOpen: (id: string) => void;
  /** Called with the task id on drag start and with null when the drag ends. */
  onDragStart: (id: string | null) => void;
}) {
  const state = today ? dueState(task, today) : "later";
  return (
    <button
      type="button"
      draggable
      onDragStart={e => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", task.id); onDragStart(task.id); }}
      onDragEnd={() => onDragStart(null)}
      onClick={() => onOpen(task.id)}
      title={`${task.title}${task.assignee ? ` · @${task.assignee}` : ""}${epic ? ` · ${epic.title}` : ""}`}
      data-testid="calendar-task"
      className={[
        "w-full flex items-center gap-1 text-left text-[10px] leading-tight px-1 py-[3px] rounded-[2px]",
        "bg-surface border border-secondary border-l-2 cursor-grab hover:border-primary transition-colors",
        state === "overdue" ? "border-l-error" : state === "done" ? "border-l-success opacity-60" : "border-l-outline",
      ].join(" ")}
      style={epic && state !== "overdue" && state !== "done" ? { borderLeftColor: epic.color } : undefined}
    >
      <span className={`prio prio-${task.priority} shrink-0`} />
      <span className={`truncate ${task.status === "done" ? "line-through text-dim" : ""}`}>{task.title}</span>
    </button>
  );
}

// ─── Main ──────────────────────────────────────────────────────

export default function CalendarClient({
  initialTasks, sprints, epics, users, boardSettings, initialMonth, currentUser,
}: Props) {
  const today = useToday();
  const [tasks, setTasks]       = useState<Task[]>(initialTasks);
  const [month, setMonth]       = useState(initialMonth ?? "");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const [filterAssignee, setFilterAssignee] = usePersistentFilter("calendar_filterAssignee");
  const [hideDone,       setHideDone]       = usePersistentFilter("calendar_hideDone");
  const [undatedScope,   setUndatedScope]   = usePersistentFilter("calendar_undatedScope");
  const [showUndated,    setShowUndated]    = usePersistentFilter("calendar_showUndated");
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [showSubscribe, setShowSubscribe] = useState(false);
  const [error, setError]       = useState("");
  const dragId = useRef<string | null>(null);

  // Without ?month= the grid starts at the viewer's month once it is known.
  useEffect(() => {
    if (!month && today) setMonth(monthOf(today));
  }, [month, today]);

  // Keep the URL shareable/reloadable without a server round trip.
  const goTo = useCallback((next: string) => {
    setMonth(next);
    setExpanded(null);
    const url = new URL(window.location.href);
    url.searchParams.set("month", next);
    window.history.replaceState(null, "", url);
  }, []);

  // ←/→ switch months, "t" jumps to today (ignored while typing or in the dialog).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (detailId || showSubscribe || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true]")) return;
      if (!month) return;
      if (e.key === "ArrowLeft")  goTo(addMonths(month, -1));
      if (e.key === "ArrowRight") goTo(addMonths(month, 1));
      if (e.key === "t" && today) goTo(monthOf(today));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [month, today, detailId, showSubscribe, goTo]);

  const epicMap = useMemo(() => Object.fromEntries(epics.map(e => [e.id, e])), [epics]);
  const assigneeNames = assigneeOptions(users, tasks, currentUser, filterAssignee);

  const visible = useMemo(() => tasks.filter(t =>
    matchesAssignee(t, filterAssignee, currentUser) && !(hideDone && t.status === "done"),
  ), [tasks, filterAssignee, currentUser, hideDone]);

  const byDay   = useMemo(() => tasksByDay(visible), [visible]);
  const weeks   = useMemo(() => (month ? monthGrid(month) : []), [month]);
  const overdue = useMemo(() => (today ? overdueTasks(visible, today) : []), [visible, today]);
  const datedInMonth = month ? visible.filter(t => t.due?.startsWith(month)).length : 0;

  // "No due date" list: tasks of the chosen sprint (default: the active one).
  const activeSprint = sprints.find(s => s.status === "active");
  const scopeSprint  = undatedScope === UNDATED_ALL ? undefined
    : sprints.find(s => s.id === undatedScope && s.status !== "closed") ?? activeSprint;
  const undated = useMemo(() => undatedTasks(visible, scopeSprint?.id), [visible, scopeSprint?.id]);

  /** Sets (or clears) a task's due date; optimistic with rollback. */
  const moveDue = useCallback(async (id: string, due: string | null) => {
    const prev = tasks.find(t => t.id === id);
    if (!prev || (prev.due ?? null) === due) return;
    setError("");
    setTasks(list => list.map(t => t.id === id ? { ...t, due: due ?? undefined } : t));
    try {
      const res = await fetch(`/api/tasks/${id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        // null clears the field (undefined would be dropped by JSON.stringify).
        body:    JSON.stringify({ due }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not move the task");
      setTasks(list => list.map(t => t.id === id ? data as Task : t));
    } catch (err) {
      setTasks(list => list.map(t => t.id === id ? prev : t));
      setError(`${prev.title}: ${(err as Error).message}`);
    }
  }, [tasks]);

  const dropZone = (target: string, due: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragId.current) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dragOver !== target) setDragOver(target);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!(e.currentTarget as Element).contains(e.relatedTarget as Node)) setDragOver(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(null);
      const id = dragId.current;
      dragId.current = null;
      if (id) void moveDue(id, due);
    },
  });
  const startDrag = useCallback((id: string | null) => {
    dragId.current = id;
    if (!id) setDragOver(null);
  }, []);

  const handleTaskSaved = useCallback((updated: Task) => {
    setTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
  }, []);

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-secondary bg-surface shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-md font-semibold tracking-tight">Calendar</h1>
          {month && <span className="text-xs text-muted" data-testid="calendar-month">{monthTitle(month)}</span>}
          {month && <span className="text-2xs text-dim">{datedInMonth} due</span>}
        </div>
        <div className="flex items-center gap-1">
          <button className="btn-ghost py-1 text-2xs" disabled={!month} onClick={() => goTo(addMonths(month, -1))} title="Previous month (←)">‹</button>
          <button className="btn-ghost py-1 text-2xs" disabled={!today} onClick={() => goTo(monthOf(today))} title="Today (t)">Today</button>
          <button className="btn-ghost py-1 text-2xs" disabled={!month} onClick={() => goTo(addMonths(month, 1))} title="Next month (→)">›</button>
          <button
            className={`btn-ghost py-1 text-2xs ml-2 ${showUndated !== "0" ? "text-primary" : ""}`}
            onClick={() => setShowUndated(showUndated === "0" ? "" : "0")}
            aria-pressed={showUndated !== "0"}
            title="Tasks without due date – drag them onto a day"
          >
            No date ({undated.length})
          </button>
          <button className="btn-ghost py-1 text-2xs" onClick={() => setShowSubscribe(true)} title="Subscribe via iCal in your calendar app">
            Subscribe
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-2 px-5 py-2 border-b border-secondary bg-background shrink-0 overflow-x-auto scrollbar-none">
        <span className="text-2xs text-dim mr-1">Filter</span>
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
        <label className="flex items-center gap-1 text-2xs text-muted cursor-pointer whitespace-nowrap">
          <input type="checkbox" checked={hideDone === "1"} onChange={e => setHideDone(e.target.checked ? "1" : "")} />
          Hide done
        </label>
        {overdue.length > 0 && (
          <span className="ml-auto flex items-center gap-1.5 text-2xs whitespace-nowrap" data-testid="calendar-overdue">
            <span className="text-error">⚠ {overdue.length} overdue:</span>
            {overdue.slice(0, 3).map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetailId(t.id)}
                className="bg-transparent border-0 p-0 cursor-pointer text-muted hover:text-primary truncate max-w-[140px]"
                title={`${t.title} (due ${t.due})`}
              >
                {t.title}
              </button>
            ))}
            {overdue.length > 3 && <span className="text-dim">+{overdue.length - 3}</span>}
          </span>
        )}
      </div>

      {error && (
        <div className="form-error mx-5 mt-2 flex items-center justify-between" role="alert">
          <span>{error}</span>
          <button className="bg-transparent border-0 cursor-pointer text-inherit" onClick={() => setError("")}>✕</button>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
      {/* Grid */}
      <div className="flex-1 overflow-auto">
        <div className="min-w-[720px] flex flex-col h-full">
          <div className="grid grid-cols-7 border-b border-secondary bg-surface sticky top-0 z-10">
            {WEEKDAYS.map(d => <div key={d} className="label px-2 py-1.5">{d}</div>)}
          </div>
          {weeks.map(week => {
            const spans = sprintSpans(week, sprints);
            return (
              <div key={week[0]} className="flex-1 flex flex-col border-b border-secondary min-h-[110px]">
                {spans.length > 0 && (
                  <div className="grid grid-cols-7 gap-y-px px-px pt-px" data-testid="sprint-band">
                    {spans.map(s => (
                      <div
                        key={s.id}
                        style={{ gridColumn: `${s.from + 1} / ${s.to + 2}` }}
                        className={[
                          "text-[9px] leading-none px-1.5 py-[3px] border truncate",
                          SPRINT_CLASS[s.status] ?? SPRINT_CLASS.planned,
                          s.starts ? "rounded-l-full ml-1" : "border-l-0",
                          s.ends ? "rounded-r-full mr-1" : "border-r-0",
                        ].join(" ")}
                        title={`Sprint ${s.title} (${s.status})`}
                      >
                        {s.starts || s.from === 0 ? `⟳ ${s.title}` : " "}
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-7 flex-1">
                  {week.map(day => {
                    const inMonth  = monthOf(day) === month;
                    const isToday  = day === today;
                    const dayTasks = byDay.get(day) ?? [];
                    const showAll  = expanded === day;
                    const shown    = showAll ? dayTasks : dayTasks.slice(0, MAX_PER_DAY);
                    return (
                      <div
                        key={day}
                        data-day={day}
                        {...dropZone(day, day)}
                        className={[
                          "flex flex-col gap-0.5 p-1 border-r border-divider last:border-r-0 min-w-0 transition-colors duration-75",
                          dragOver === day ? "bg-accent outline outline-1 outline-primary/60 -outline-offset-1"
                            : inMonth ? "bg-background" : "bg-surface/40",
                        ].join(" ")}
                      >
                        <div className="flex items-center justify-between px-0.5">
                          <span className={[
                            "text-2xs leading-none",
                            isToday ? "bg-primary text-background rounded-full px-1.5 py-0.5 font-bold" : inMonth ? "text-muted" : "text-dim",
                          ].join(" ")}>
                            {Number(day.slice(8))}
                          </span>
                          {dayTasks.length > 0 && <span className="text-[9px] text-dim">{dayTasks.length}</span>}
                        </div>
                        {shown.map(t => (
                          <TaskChip key={t.id} task={t} today={today} epic={t.epic ? epicMap[t.epic] : undefined} onOpen={setDetailId} onDragStart={startDrag} />
                        ))}
                        {dayTasks.length > MAX_PER_DAY && (
                          <button
                            type="button"
                            onClick={() => setExpanded(showAll ? null : day)}
                            className="text-[9px] text-dim hover:text-primary bg-transparent border-0 p-0 cursor-pointer text-left px-1"
                          >
                            {showAll ? "show less" : `+${dayTasks.length - MAX_PER_DAY} more`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!month && <div className="p-6 text-xs text-muted">Loading…</div>}
        </div>
      </div>

      {/* No due date: drag from here onto a day, or drop a task here to clear its date */}
      {showUndated !== "0" && (
        <aside
          {...dropZone("__undated__", null)}
          data-testid="calendar-undated"
          className={[
            "w-56 shrink-0 border-l border-secondary flex-col overflow-hidden hidden md:flex transition-colors duration-75",
            dragOver === "__undated__" ? "bg-accent" : "bg-surface",
          ].join(" ")}
        >
          <div className="px-3 py-2 border-b border-secondary flex flex-col gap-1.5">
            <span className="label">No due date · {undated.length}</span>
            <select
              value={scopeSprint ? scopeSprint.id : UNDATED_ALL}
              onChange={e => setUndatedScope(e.target.value)}
              className="field-input py-0.5 text-2xs"
              aria-label="Which tasks without due date"
            >
              <option value={UNDATED_ALL}>All open tasks</option>
              {sprints.filter(s => s.status !== "closed").map(s => (
                <option key={s.id} value={s.id}>{s.title}{s.status === "active" ? " ●" : ""}</option>
              ))}
            </select>
          </div>
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
            {undated.length === 0 && (
              <p className="text-2xs text-dim p-1">Every open task here has a due date.</p>
            )}
            {undated.map(t => (
              <TaskChip key={t.id} task={t} today={today} epic={t.epic ? epicMap[t.epic] : undefined} onOpen={setDetailId} onDragStart={startDrag} />
            ))}
          </div>
          <p className="text-[9px] text-dim px-3 py-1.5 border-t border-secondary leading-snug">
            Drag onto a day to set the date · drop a task here to remove it
          </p>
        </aside>
      )}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-3 px-5 py-1.5 border-t border-secondary bg-surface shrink-0 text-[9px] text-dim">
        <span className="border-l-2 border-l-error pl-1">overdue</span>
        <span className="border-l-2 border-l-success pl-1">done</span>
        <span>Sprints: <span className="text-primary">active</span> · <span className="text-info">planned</span> · closed</span>
        <span className="ml-auto hidden sm:inline">drag to reschedule · ← → month · t today</span>
      </div>

      {showSubscribe && <CalendarSubscribe onClose={() => setShowSubscribe(false)} />}

      {detailId && (
        <TaskDetailModal
          key={detailId}
          taskId={detailId}
          sprints={sprints}
          epics={epics}
          users={users}
          onClose={() => setDetailId(null)}
          onOpenTask={setDetailId}
          onSaved={handleTaskSaved}
          showComments={boardSettings?.showComments ?? true}
          showStoryPoints={boardSettings?.showStoryPoints ?? true}
        />
      )}
    </div>
  );
}
