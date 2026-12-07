"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { formatTagInput, parseTagInput } from "@/lib/tags";
import { groupActivity, type TaskEventView } from "@/lib/activity";
import { applyMention, mentionQueryAt, splitMentions, suggestMentions, type MentionQuery } from "@/lib/mentions";
import { useSession } from "next-auth/react";
import TaskBodyView from "@/components/TaskBodyView";
import TaskDependencies from "@/components/TaskDependencies";
import type { ChecklistOp } from "@/lib/checklist";
import type { DependencyView } from "@/lib/dependencies";
import type { Task, Sprint, Epic, Comment } from "@/lib/data";

interface Props {
  taskId: string;
  sprints: Sprint[];
  epics: Epic[];
  users: string[];
  onClose: () => void;
  onSaved: (task: Task) => void;
  showComments?:    boolean;
  showStoryPoints?: boolean;
  /** Opens another task (e.g. a blocker) in place of this one. */
  onOpenTask?:      (id: string) => void;
  /** Fresh blockers/blocked tasks after a change, so lists can update their ⛔ badges. */
  onDependenciesChanged?: (taskId: string, view: DependencyView) => void;
}

export default function TaskDetailModal({
  taskId,
  sprints,
  epics,
  users,
  onClose,
  onSaved,
  showComments    = true,
  showStoryPoints = true,
  onOpenTask,
  onDependenciesChanged,
}: Props) {
  const { data: session } = useSession();
  const isAdmin     = session?.user?.role === "admin";
  const canDelete   = isAdmin || (session?.user?.permissions ?? []).includes("canDelete");
  const [task, setTask]       = useState<Task | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [saving, setSaving]   = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const [comments, setComments]       = useState<Comment[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [commenting, setCommenting]   = useState(false);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention]             = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex]   = useState(0);
  const suggestions = useMemo(
    () => (mention ? suggestMentions(mention.query, users, session?.user?.name ?? undefined) : []),
    [mention, users, session?.user?.name],
  );

  const updateMention = (el: HTMLTextAreaElement) => {
    const q = el.selectionStart === el.selectionEnd ? mentionQueryAt(el.value, el.selectionStart) : null;
    setMention(q);
    setMentionIndex(0);
  };

  const pickMention = (username: string) => {
    const el = commentInputRef.current;
    if (!el || !mention) return;
    const next = applyMention(commentBody, el.selectionStart, mention, username);
    setCommentBody(next.text);
    setMention(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  const [events, setEvents]           = useState<TaskEventView[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    fetch(`/api/tasks/${taskId}`)
      .then(async r => {
        // 404: archived or deleted meanwhile (e.g. opened from a notification).
        if (r.ok) setTask(await r.json());
        else setError(r.status === 404 ? "This task was archived or deleted." : "Failed to load task");
        setLoading(false);
      })
      .catch(() => { setError("Failed to load task"); setLoading(false); });

    fetch(`/api/tasks/${taskId}/comments`)
      .then(r => r.json())
      .then(setComments)
      .catch(() => {});
  }, [taskId]);

  // History is loaded lazily the first time it is opened.
  useEffect(() => {
    if (!showHistory || events) return;
    fetch(`/api/tasks/${taskId}/activity`)
      .then(r => (r.ok ? r.json() : []))
      .then(setEvents)
      .catch(() => setEvents([]));
  }, [showHistory, events, taskId]);

  const activity = useMemo(() => groupActivity(events ?? [], {
    sprints: Object.fromEntries(sprints.map(s => [s.id, s.title])),
    epics:   Object.fromEntries(epics.map(e => [e.id, e.title])),
  }), [events, sprints, epics]);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setCommenting(true);
    const res = await fetch(`/api/tasks/${taskId}/comments`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ body: commentBody.trim() }),
    });
    setCommenting(false);
    if (res.ok) {
      const comment = await res.json();
      setComments(prev => [...prev, comment]);
      setCommentBody("");
      setMention(null);
    }
  };

  /** One checklist edit; on a conflict the task is reloaded so the user sees the current list. */
  const handleChecklist = async (op: ChecklistOp): Promise<boolean> => {
    setError("");
    const res = await fetch(`/api/tasks/${taskId}/checklist`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(op),
    });
    if (res.ok) {
      const updated: Task = await res.json();
      setTask(updated);
      setEvents(null); // history is stale now; reloaded when open
      onSaved(updated);
      return true;
    }
    const json = await res.json().catch(() => ({}));
    setError(json.error ?? "Failed to update the checklist");
    if (res.status === 409) {
      const fresh = await fetch(`/api/tasks/${taskId}`);
      if (fresh.ok) setTask(await fresh.json());
    }
    return false;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!task) return;
    setSaving(true);
    setError("");

    const fd = new FormData(e.currentTarget);
    const payload: Record<string, unknown> = {
      title:    (fd.get("title") as string).trim(),
      status:   fd.get("status"),
      priority: fd.get("priority"),
      body:     fd.get("body") ?? "",
      // null (not undefined) so the server clears fields the user emptied;
      // undefined keys are dropped by JSON.stringify and would be ignored.
      epic:     fd.get("epic")     || null,
      sprint:   selectedSprint     || null,
      assignee: fd.get("assignee") || null,
      due:      dueValue           || null,
      estimate: fd.get("estimate") ? Number(fd.get("estimate")) : null,
      tags:     parseTagInput((fd.get("tags") as string | null) ?? ""),
    };

    const res = await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    setSaving(false);
    if (!res.ok) {
      const json = await res.json();
      setError(json.error ?? "Failed to save");
      return;
    }

    onSaved(await res.json());
    onClose();
  };

  const handleDelete = async () => {
    if (!confirm("Delete this task?")) return;
    await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    onSaved({ ...task!, status: "backlog" } as Task);
    onClose();
  };

  const [selectedSprint, setSelectedSprint] = useState<string>("");
  const [dueValue, setDueValue]             = useState<string>("");

  useEffect(() => {
    if (task) {
      setSelectedSprint(task.sprint ?? "");
      setDueValue(task.due ?? "");
    }
  }, [task]);

  const handleSprintChange = (sprintId: string) => {
    setSelectedSprint(sprintId);
    if (sprintId) {
      const sprint = sprints.find(s => s.id === sprintId);
      if (sprint?.endDate) setDueValue(sprint.endDate);
    }
  };

  const epicLabel   = task?.epic    ? epics.find(e => e.id === task.epic)?.title       ?? task.epic    : null;
  const sprintLabel = task?.sprint  ? sprints.find(s => s.id === task.sprint)?.title   ?? task.sprint  : null;

  return (
    <div
      className="modal-overlay"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal w-[min(560px,95vw)]">
        <div className="modal-header">
          <span className="label">{isEditing ? "Edit Task" : "Task"}</span>
          <button
            onClick={onClose}
            className="text-muted hover:text-ink text-sm cursor-pointer
                       bg-transparent border-0 p-1 leading-none"
          >
            ✕
          </button>
        </div>

        {loading && (
          <div className="py-8 text-center text-xs text-muted">Loading…</div>
        )}

        {!loading && !task && (
          <div className="py-8 text-center text-xs text-muted">{error || "Task not found."}</div>
        )}

        {/* ── View mode ── */}
        {!loading && task && !isEditing && (
          <div className="flex flex-col gap-3">
            <div className="text-base font-medium leading-snug">{task.title}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span><span className="text-dim">Status</span> {task.status}</span>
              <span><span className="text-dim">Priority</span> {task.priority}</span>
              {showStoryPoints && task.estimate != null && <span><span className="text-dim">Points</span> {task.estimate}</span>}
              {task.due       && <span><span className="text-dim">Due</span> {task.due}</span>}
              {task.assignee  && <span><span className="text-dim">Assignee</span> @{task.assignee}</span>}
              {epicLabel      && <span><span className="text-dim">Epic</span> {epicLabel}</span>}
              {sprintLabel    && <span><span className="text-dim">Sprint</span> {sprintLabel}</span>}
              {task.createdBy && <span><span className="text-dim">Created by</span> {task.createdBy}</span>}
              {task.tags.length > 0 && (
                <span><span className="text-dim">Tags</span> {task.tags.map(t => `#${t}`).join(" ")}</span>
              )}
            </div>
            <TaskBodyView body={task.body} onOp={handleChecklist} />
            {error && <div className="form-error">{error}</div>}

            <TaskDependencies
              taskId={taskId}
              onOpenTask={onOpenTask}
              onChanged={view => {
                setEvents(null); // history is stale now; reloaded when open
                onDependenciesChanged?.(taskId, view);
              }}
            />

            {/* Comments */}
            {showComments && <div className="flex flex-col gap-2 pt-1 border-t border-secondary">
              <span className="label text-dim">
                Comments{comments.length > 0 && ` · ${comments.length}`}
              </span>
              {comments.map(c => (
                <div key={c.id} className="flex flex-col gap-0.5">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xs font-medium text-ink">@{c.author}</span>
                    <span className="text-[10px] text-dim">
                      {new Date(c.created).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-muted leading-relaxed whitespace-pre-wrap">
                    {splitMentions(c.body, users).map((seg, i) => seg.mention ? (
                      <span key={i} className="font-medium text-primary">{seg.text}</span>
                    ) : seg.text)}
                  </p>
                </div>
              ))}
              <form onSubmit={handleAddComment} className="flex flex-col gap-1.5 mt-1">
                <div className="relative">
                  <textarea
                    ref={commentInputRef}
                    value={commentBody}
                    onChange={e => { setCommentBody(e.target.value); updateMention(e.target); }}
                    onClick={e => updateMention(e.currentTarget)}
                    onBlur={() => setMention(null)}
                    onKeyDown={e => {
                      if (suggestions.length > 0) {
                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                          e.preventDefault();
                          const step = e.key === "ArrowDown" ? 1 : -1;
                          setMentionIndex(i => (i + step + suggestions.length) % suggestions.length);
                          return;
                        }
                        if ((e.key === "Enter" || e.key === "Tab") && !e.metaKey && !e.ctrlKey) {
                          e.preventDefault();
                          pickMention(suggestions[Math.min(mentionIndex, suggestions.length - 1)]);
                          return;
                        }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setMention(null);
                          return;
                        }
                      }
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleAddComment(e);
                    }}
                    onKeyUp={e => {
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
                        updateMention(e.currentTarget);
                      }
                    }}
                    rows={2}
                    placeholder="Add a comment… (@ to mention)"
                    aria-autocomplete="list"
                    aria-expanded={suggestions.length > 0}
                    aria-controls="mention-suggestions"
                    className="field-input resize-none text-xs w-full"
                  />
                  {suggestions.length > 0 && (
                    <ul
                      id="mention-suggestions"
                      role="listbox"
                      className="absolute left-0 bottom-full mb-1 z-10 min-w-[10rem] max-w-full rounded border border-secondary bg-surface shadow-lg py-1 text-xs"
                    >
                      {suggestions.map((u, i) => (
                        <li
                          key={u}
                          role="option"
                          aria-selected={i === mentionIndex}
                          // mousedown (not click) so the textarea keeps focus
                          onMouseDown={e => { e.preventDefault(); pickMention(u); }}
                          onMouseEnter={() => setMentionIndex(i)}
                          className={`px-2 py-1 cursor-pointer truncate ${i === mentionIndex ? "bg-secondary text-ink" : "text-muted"}`}
                        >
                          @{u}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={commenting || !commentBody.trim()}
                    className="btn-primary py-1 text-xs"
                  >
                    {commenting ? "Posting…" : "Post"}
                  </button>
                  <span className="text-[10px] text-dim">⌘↵ to submit</span>
                </div>
              </form>
            </div>}

            {/* History (activity log) */}
            <div className="flex flex-col gap-2 pt-1 border-t border-secondary">
              <button
                type="button"
                onClick={() => setShowHistory(v => !v)}
                className="label text-dim text-left bg-transparent border-0 p-0 cursor-pointer hover:text-ink"
                aria-expanded={showHistory}
              >
                {showHistory ? "▾" : "▸"} History
                {events && events.length > 0 && ` · ${activity.length}`}
              </button>
              {showHistory && events === null && (
                <span className="text-[10px] text-dim">Loading…</span>
              )}
              {showHistory && events !== null && activity.length === 0 && (
                <span className="text-[10px] text-dim">No recorded changes yet.</span>
              )}
              {showHistory && activity.length > 0 && (
                <ol className="flex flex-col gap-1.5 max-h-48 overflow-y-auto list-none m-0 p-0">
                  {activity.map(entry => (
                    <li key={entry.key} className="flex flex-col gap-0.5">
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xs font-medium text-ink">
                          {entry.actor ? `@${entry.actor}` : "someone"}
                        </span>
                        <span className="text-[10px] text-dim">
                          {new Date(entry.created).toLocaleString()}
                        </span>
                      </div>
                      {entry.lines.map((line, i) => (
                        <span key={i} className="text-xs text-muted leading-relaxed">{line}</span>
                      ))}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="modal-footer">
              {canDelete && (
                <button type="button" onClick={handleDelete} className="btn-danger mr-auto">
                  Delete
                </button>
              )}
              <button type="button" onClick={onClose} className="btn-ghost">Close</button>
              <button type="button" onClick={() => setIsEditing(true)} className="btn-primary">Edit</button>
            </div>
          </div>
        )}

        {/* ── Edit mode ── */}
        {!loading && task && isEditing && (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div className="field">
              <label className="field-label">Title</label>
              <input type="text" name="title" defaultValue={task.title} className="field-input" required />
            </div>
            <div className="flex gap-2">
              <div className="field">
                <label className="field-label">Status</label>
                <select name="status" defaultValue={task.status} className="field-input">
                  <option value="backlog">Backlog</option>
                  <option value="todo">To Do</option>
                  <option value="in-progress">In Progress</option>
                  <option value="review">Review</option>
                  <option value="done">Done</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label">Priority</label>
                <select name="priority" defaultValue={task.priority} className="field-input">
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              {showStoryPoints && (
                <div className="field">
                  <label className="field-label">Points</label>
                  <input
                    type="number" name="estimate" defaultValue={task.estimate ?? ""}
                    className="field-input" placeholder="—" min="1" max="99"
                  />
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <div className="field">
                <label className="field-label">Epic</label>
                <select name="epic" defaultValue={task.epic ?? ""} className="field-input">
                  <option value="">— no epic —</option>
                  {epics.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label">Sprint</label>
                <select
                  name="sprint"
                  value={selectedSprint}
                  onChange={e => handleSprintChange(e.target.value)}
                  className="field-input"
                >
                  <option value="">— no sprint —</option>
                  {sprints.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label">Due</label>
                <input
                  type="date"
                  name="due"
                  value={dueValue}
                  onChange={e => setDueValue(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <div className="field flex-1">
                <label className="field-label">Assignee</label>
                <select name="assignee" defaultValue={task.assignee ?? ""} className="field-input">
                  <option value="">— unassigned —</option>
                  {users.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              {task.createdBy && (
                <div className="field flex-1">
                  <label className="field-label">Created by</label>
                  <div className="field-input text-muted">{task.createdBy}</div>
                </div>
              )}
            </div>
            <div className="field">
              <label className="field-label">Tags</label>
              <input
                type="text" name="tags" defaultValue={formatTagInput(task.tags)}
                className="field-input" placeholder="e.g. ui, bug"
              />
            </div>
            <div className="field">
              <label className="field-label">Description</label>
              <textarea
                name="body" rows={5} defaultValue={task.body}
                className="field-input resize-y font-mono text-xs leading-relaxed"
                placeholder="Markdown supported…"
              />
            </div>
            {error && <div className="form-error">{error}</div>}
            <div className="modal-footer">
              {canDelete && (
                <button type="button" onClick={handleDelete} className="btn-danger mr-auto">
                  Delete
                </button>
              )}
              <button type="button" onClick={() => setIsEditing(false)} className="btn-ghost">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
