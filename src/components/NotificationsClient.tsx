"use client";

import { useState } from "react";
import type { BoardSettings, Epic, Notification, Sprint } from "@/lib/data";
import { splitMentions } from "@/lib/mentions";
import {
  NOTIFICATIONS_CHANGED_EVENT, NOTIFICATION_KIND_LABEL, NOTIFICATION_PAGE_SIZE, notificationKind,
} from "@/lib/notifications";
import TaskDetailModal from "@/components/TaskDetailModal";

interface Props {
  initialNotifications: Notification[];
  /** Unread notifications in total – may be more than the first page shows. */
  initialUnread: number;
  me:            string;
  sprints:       Sprint[];
  epics:         Epic[];
  users:         string[];
  boardSettings: BoardSettings;
}

async function postMarkRead(ids?: string[]): Promise<boolean> {
  try {
    const res = await fetch("/api/notifications", {
      method: "POST",
      ...(ids && { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }),
    });
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
    return res.ok;
  } catch {
    return false;
  }
}

export default function NotificationsClient({
  initialNotifications, initialUnread, me, sprints, epics, users, boardSettings,
}: Props) {
  const [items, setItems]       = useState<Notification[]>(initialNotifications);
  const [unread, setUnread]     = useState(initialUnread);
  const [hasMore, setHasMore]   = useState(initialNotifications.length >= NOTIFICATION_PAGE_SIZE);
  const [loading, setLoading]   = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [marking, setMarking]   = useState(false);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [error, setError]       = useState("");

  const visible = onlyUnread ? items.filter(n => !n.read) : items;

  const markRead = async (ids?: string[]) => {
    const target = ids ? new Set(ids) : null;
    const newlyRead = items.filter(n => !n.read && (!target || target.has(n.id))).length;
    // Optimistic; on failure the previous state comes back.
    const previous = { items, unread };
    setItems(prev => prev.map(n => (!target || target.has(n.id) ? { ...n, read: true } : n)));
    setUnread(u => (target ? Math.max(0, u - newlyRead) : 0));
    setError("");
    if (!(await postMarkRead(ids))) {
      setItems(previous.items);
      setUnread(previous.unread);
      setError("Could not mark as read – please reload.");
    }
  };

  const loadOlder = async () => {
    const last = items[items.length - 1];
    if (!last) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/notifications?before=${encodeURIComponent(last.id)}`);
      if (!res.ok) throw new Error(String(res.status));
      const page: Notification[] = await res.json();
      setItems(prev => {
        const known = new Set(prev.map(n => n.id));
        return [...prev, ...page.filter(n => !known.has(n.id))];
      });
      setHasMore(page.length >= NOTIFICATION_PAGE_SIZE);
    } catch {
      setError("Could not load older notifications.");
    } finally {
      setLoading(false);
    }
  };

  const markAllRead = async () => {
    setMarking(true);
    await markRead();
    setMarking(false);
  };

  const open = (n: Notification) => {
    setOpenTask(n.taskId);
    if (!n.read) void markRead([n.id]);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3
                      border-b border-secondary bg-surface shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-md font-semibold tracking-tight">Notifications</h1>
          {unread > 0 && (
            <span className="text-2xs text-muted">{unread} unread</span>
          )}
          {error && <span className="text-2xs text-error">{error}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnread(v => !v)}
            aria-pressed={onlyUnread}
            className={["btn-ghost py-1 text-2xs", onlyUnread ? "text-primary" : ""].join(" ")}
            title="Show only unread notifications"
          >
            {onlyUnread ? "● Unread only" : "○ Unread only"}
          </button>
          {unread > 0 && (
            <button
              onClick={markAllRead}
              disabled={marking}
              className="btn-ghost py-1 text-2xs"
            >
              Mark all read
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-dim">
            <span className="text-2xl">◫</span>
            <p className="text-2xs">
              {onlyUnread && items.length > 0 ? "No unread notifications loaded." : "No notifications yet."}
            </p>
            {onlyUnread && unread > 0 && hasMore && (
              <button type="button" onClick={loadOlder} disabled={loading} className="btn-ghost py-1 text-2xs">
                {loading ? "Loading…" : "Load older"}
              </button>
            )}
          </div>
        ) : (
          <>
          <ul className="divide-y divide-secondary">
            {visible.map(n => {
              const kind = notificationKind(n, me, users);
              return (
                <li
                  key={n.id}
                  className={[
                    "group relative flex flex-col gap-1 px-5 py-3.5 transition-colors hover:bg-overlay/50",
                    n.read ? "opacity-60 hover:opacity-100" : "bg-overlay/30",
                  ].join(" ")}
                >
                  <div className="flex items-center gap-2">
                    {!n.read && (
                      <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" aria-label="unread" />
                    )}
                    {/* The whole row is clickable via this button's ::after overlay. */}
                    <button
                      type="button"
                      onClick={() => open(n)}
                      className="text-xs font-medium text-ink text-left truncate bg-transparent border-0 p-0
                                 cursor-pointer hover:underline after:absolute after:inset-0 after:content-['']"
                      title="Open task"
                    >
                      {n.taskTitle}
                    </button>
                    <span className={[
                      "text-2xs shrink-0",
                      kind === "mention" ? "text-primary font-medium" : kind === "due" ? "text-orange" : "text-muted",
                    ].join(" ")}>
                      · {kind === "comment" || kind === "due" ? "" : `@${n.commentAuthor} `}{NOTIFICATION_KIND_LABEL[kind]}
                    </span>
                    <span className="text-2xs text-dim ml-auto shrink-0">
                      {new Date(n.created).toLocaleDateString("de-DE", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => void markRead([n.id])}
                        className="relative z-10 text-2xs text-muted hover:text-ink bg-transparent border-0
                                   px-1 cursor-pointer shrink-0"
                        title="Mark as read"
                        aria-label={`Mark "${n.taskTitle}" as read`}
                      >
                        ✓
                      </button>
                    )}
                  </div>
                  {kind === "due" && (
                    <p className="text-2xs text-muted leading-relaxed pl-3.5">⏰ This task {n.commentBody}.</p>
                  )}
                  {kind !== "assigned" && kind !== "due" && (
                    <p className="text-2xs text-muted leading-relaxed pl-3.5 whitespace-pre-wrap break-words">
                      <span className="font-medium text-ink">@{n.commentAuthor}</span>{" "}
                      {splitMentions(n.commentBody, users).map((seg, i) => seg.mention ? (
                        <span key={i} className="font-medium text-primary">{seg.text}</span>
                      ) : seg.text)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {hasMore && (
            <div className="flex justify-center py-3">
              <button type="button" onClick={loadOlder} disabled={loading} className="btn-ghost py-1 text-2xs">
                {loading ? "Loading…" : "Load older"}
              </button>
            </div>
          )}
          </>
        )}
      </div>

      {openTask && (
        <TaskDetailModal
          key={openTask}
          taskId={openTask}
          sprints={sprints}
          epics={epics}
          users={users}
          onClose={() => setOpenTask(null)}
          onSaved={() => {}}
          showComments={boardSettings.showComments}
          showStoryPoints={boardSettings.showStoryPoints}
        />
      )}
    </div>
  );
}
