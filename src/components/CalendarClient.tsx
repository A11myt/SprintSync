"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Task, Sprint, Epic, BoardSettings } from "@/lib/data";
import { usePersistentFilter } from "@/hooks/usePersistentFilter";
import { useToday } from "@/hooks/useToday";
import { ASSIGNEE_ME, ASSIGNEE_NONE, assigneeOptions, matchesAssignee } from "@/lib/assignee-filter";
import { addMonths, monthGrid, monthOf, overdueTasks, sprintSpans, tasksByDay } from "@/lib/calendar";
import { dueState } from "@/lib/due";
import TaskDetailModal from "@/components/TaskDetailModal";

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

function TaskChip({ task, today, epic, onOpen }: {
  task: Task; today: string; epic?: Epic; onOpen: (id: string) => void;
}) {
  const state = today ? dueState(task, today) : "later";
  return (
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      title={`${task.title}${task.assignee ? ` · @${task.assignee}` : ""}${epic ? ` · ${epic.title}` : ""}`}
      data-testid="calendar-task"
      className={[
        "w-full flex items-center gap-1 text-left text-[10px] leading-tight px-1 py-[3px] rounded-[2px]",
        "bg-surface border border-secondary border-l-2 cursor-pointer hover:border-primary transition-colors",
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
      if (detailId || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true]")) return;
      if (!month) return;
      if (e.key === "ArrowLeft")  goTo(addMonths(month, -1));
      if (e.key === "ArrowRight") goTo(addMonths(month, 1));
      if (e.key === "t" && today) goTo(monthOf(today));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [month, today, detailId, goTo]);

  const epicMap = useMemo(() => Object.fromEntries(epics.map(e => [e.id, e])), [epics]);
  const assigneeNames = assigneeOptions(users, tasks, currentUser, filterAssignee);

  const visible = useMemo(() => tasks.filter(t =>
    matchesAssignee(t, filterAssignee, currentUser) && !(hideDone && t.status === "done"),
  ), [tasks, filterAssignee, currentUser, hideDone]);

  const byDay   = useMemo(() => tasksByDay(visible), [visible]);
  const weeks   = useMemo(() => (month ? monthGrid(month) : []), [month]);
  const overdue = useMemo(() => (today ? overdueTasks(visible, today) : []), [visible, today]);
  const datedInMonth = month ? visible.filter(t => t.due?.startsWith(month)).length : 0;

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
                        className={[
                          "flex flex-col gap-0.5 p-1 border-r border-divider last:border-r-0 min-w-0",
                          inMonth ? "bg-background" : "bg-surface/40",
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
                          <TaskChip key={t.id} task={t} today={today} epic={t.epic ? epicMap[t.epic] : undefined} onOpen={setDetailId} />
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

      {/* Legend */}
      <div className="flex items-center gap-3 px-5 py-1.5 border-t border-secondary bg-surface shrink-0 text-[9px] text-dim">
        <span className="border-l-2 border-l-error pl-1">overdue</span>
        <span className="border-l-2 border-l-success pl-1">done</span>
        <span>Sprints: <span className="text-primary">active</span> · <span className="text-info">planned</span> · closed</span>
        <span className="ml-auto hidden sm:inline">← → month · t today</span>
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
          onSaved={handleTaskSaved}
          showComments={boardSettings?.showComments ?? true}
          showStoryPoints={boardSettings?.showStoryPoints ?? true}
        />
      )}
    </div>
  );
}
