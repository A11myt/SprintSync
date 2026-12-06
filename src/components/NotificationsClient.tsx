"use client";

import { useState } from "react";
import type { BoardSettings, Epic, Notification, Sprint } from "@/lib/data";
import { splitMentions } from "@/lib/mentions";
import { NOTIFICATIONS_CHANGED_EVENT, NOTIFICATION_KIND_LABEL, notificationKind } from "@/lib/notifications";
import TaskDetailModal from "@/components/TaskDetailModal";

interface Props {
  initialNotifications: Notification[];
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

export default function NotificationsClient({ initialNotifications, me, sprints, epics, users, boardSettings }: Props) {
  const [items, setItems]       = useState<Notification[]>(initialNotifications);
  const [marking, setMarking]   = useState(false);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [error, setError]       = useState("");

  const unread = items.filter(n => !n.read).length;

  const markRead = async (ids?: string[]) => {
    const target = ids ? new Set(ids) : null;
    // Optimistic; on failure the previous state comes back.
    const previous = items;
    setItems(prev => prev.map(n => (!target || target.has(n.id) ? { ...n, read: true } : n)));
    setError("");
    if (!(await postMarkRead(ids))) {
      setItems(previous);
      setError("Could not mark as read – please reload.");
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

      <div className="flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-dim">
            <span className="text-2xl">◫</span>
            <p className="text-2xs">No notifications yet.</p>
          </div>
        ) : (
          <ul className="divide-y divide-secondary">
            {items.map(n => {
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
                      kind === "mention" ? "text-primary font-medium" : "text-muted",
                    ].join(" ")}>
                      · {kind === "comment" ? "" : `@${n.commentAuthor} `}{NOTIFICATION_KIND_LABEL[kind]}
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
                  {kind !== "assigned" && (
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
