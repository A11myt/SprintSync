/**
 * notifications.ts
 * Pure helpers that decide who gets notified about what.
 */

import { findMentions } from "./mentions";
import { parseTaskIds } from "./bulk-plan";
import type { Result } from "./validation";
import { daysBetween, isDay } from "./due";

export const ASSIGNED_MESSAGE = "assigned this task to you";

export type NotificationKind = "assigned" | "mention" | "comment" | "unblocked" | "due";

export const NOTIFICATION_KINDS: readonly NotificationKind[] = ["assigned", "mention", "comment", "unblocked", "due"];

/** `commentAuthor` of due-date reminders (no person triggered them). */
export const REMINDER_AUTHOR = "sprintsync";

/** Notifications per page on /notifications and GET /api/notifications. */
export const NOTIFICATION_PAGE_SIZE = 30;

export interface NotificationDraft {
  recipient:     string;
  taskId:        string;
  taskTitle:     string;
  commentAuthor: string;
  commentBody:   string;
  kind:          NotificationKind;
}

/**
 * Notification for a (new) assignee. Returns null when there is nobody to
 * notify or the actor assigned the task to themselves.
 *
 * Reuses the comment-shaped Notification model: `commentAuthor` is the person
 * who assigned, `commentBody` the message – the UI renders "@author message".
 */
export function assignmentNotification(
  task: { id: string; title: string; assignee?: string | null },
  actor: string | undefined,
): NotificationDraft | null {
  if (!task.assignee || !actor || task.assignee === actor) return null;
  return {
    recipient:     task.assignee,
    taskId:        task.id,
    taskTitle:     task.title,
    commentAuthor: actor,
    commentBody:   ASSIGNED_MESSAGE,
    kind:          "assigned",
  };
}

/**
 * Notifications for a new comment: the task's assignee and creator plus
 * everybody @mentioned in the comment (only known usernames count). Each
 * person is notified once, never the commenter themselves.
 *
 * `users` is the list of existing usernames; mentions of unknown names are
 * ignored, so nobody gets a notification addressed to a typo.
 */
export function commentNotifications(
  task: { id: string; title: string; assignee?: string | null; createdBy?: string | null },
  author: string,
  body: string,
  users: readonly string[],
): NotificationDraft[] {
  const mentioned  = findMentions(body, users);
  const recipients = [task.assignee, task.createdBy, ...mentioned]
    .filter((u): u is string => !!u && u !== author);
  return [...new Set(recipients)].map(recipient => ({
    recipient,
    taskId:        task.id,
    taskTitle:     task.title,
    commentAuthor: author,
    commentBody:   body,
    // A mention wins over "assignee/creator": it is the more direct reason.
    kind:          mentioned.includes(recipient) ? "mention" : "comment",
  }));
}

// ─── Reading side ─────────────────────────────────────────────

/** Window event: tells the bell in AppLayout to reload its unread count right away. */
export const NOTIFICATIONS_CHANGED_EVENT = "sprintsync:notifications-changed";

/**
 * What a stored notification is about. Since the `kind` column exists it is
 * stored on creation and simply returned. Rows written before that have no
 * (or an unknown) kind, so it is derived from the text as before: the
 * assignment message marks an assignment; a comment that @mentions the
 * recipient (only known usernames count, see mentions.ts) is a mention;
 * everything else is a comment on a task the recipient assigned/created.
 */
export function notificationKind(
  n: { commentBody: string; kind?: string | null },
  recipient: string | null | undefined,
  users: readonly string[],
): NotificationKind {
  if (isNotificationKind(n.kind)) return n.kind;
  if (n.commentBody === ASSIGNED_MESSAGE) return "assigned";
  if (recipient && findMentions(n.commentBody, users).includes(recipient)) return "mention";
  return "comment";
}

export function isNotificationKind(v: unknown): v is NotificationKind {
  return typeof v === "string" && (NOTIFICATION_KINDS as readonly string[]).includes(v);
}

/** Short label for the notification list, e.g. "mentioned you". */
export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  assigned: "assigned you",
  mention:  "mentioned you",
  comment:  "commented",
  unblocked: "unblocked your task",
  due:       "reminder",
};

/**
 * Body of POST /api/notifications. Empty body (or `{}`) marks all as read;
 * `{ ids: string[] }` only those (unknown ids or other people's notifications
 * are silently ignored by the data layer). `ids: null` = all, too.
 */
export function parseMarkRead(body: unknown): Result<{ ids: string[] | null }> {
  if (body === undefined || body === null) return { ok: true, value: { ids: null } };
  if (typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const raw = (body as Record<string, unknown>).ids;
  if (raw === undefined || raw === null) return { ok: true, value: { ids: null } };
  const errors: string[] = [];
  const ids = parseTaskIds(raw, errors);
  return errors.length ? { ok: false, errors } : { ok: true, value: { ids } };
}

export type NotificationQuery =
  | { mode: "count"; today: string | null }
  | { mode: "list"; before: string | null; today: string | null };

/**
 * Query of GET /api/notifications:
 * - none                → newest page (array, unchanged for existing clients)
 * - `?before=<id>`      → the next older page after that notification
 * - `?count=unread`     → `{ unread: number }` over *all* notifications (bell)
 */
export function parseNotificationQuery(params: URLSearchParams, now: Date = new Date()): Result<NotificationQuery> {
  const count  = params.get("count");
  const before = params.get("before");
  const rawDay = params.get("today");
  const today  = rawDay === null ? null : reminderDay(rawDay, now);
  if (rawDay !== null && today === null) {
    return { ok: false, errors: ["today must be the current day as YYYY-MM-DD"] };
  }
  if (count !== null) {
    if (count !== "unread") return { ok: false, errors: ['count must be "unread"'] };
    if (before !== null)    return { ok: false, errors: ["count and before cannot be combined"] };
    return { ok: true, value: { mode: "count", today } };
  }
  if (before === null) return { ok: true, value: { mode: "list", before: null, today } };
  const id = before.trim();
  if (!id || id.length > 100) return { ok: false, errors: ["before must be a notification id"] };
  return { ok: true, value: { mode: "list", before: id, today } };
}

// ─── Due-date reminders ──────────────────────────────────────

/**
 * `?today=` sent by the browser (the viewer's local day – the server runs in
 * UTC). Accepted only within one day of the server's UTC date, which covers
 * every time zone; anything else is rejected so a client cannot fake dates
 * far ahead and trigger reminders early.
 */
export function reminderDay(value: string, now: Date = new Date()): string | null {
  if (!isDay(value)) return null;
  const utcDay = now.toISOString().slice(0, 10);
  return Math.abs(daysBetween(utcDay, value)) <= 1 ? value : null;
}

/**
 * Reminder text; contains the due date so a moved date gets a fresh reminder.
 * `tomorrow` (per-user opt-in) adds a warning the day before.
 */
export function dueReminderMessage(due: string, today: string, tomorrow = false): string | null {
  if (!isDay(due)) return null;
  const diff = daysBetween(today, due);
  if (diff === 1 && tomorrow) return `is due tomorrow (${due})`;
  if (diff === 0) return `is due today (${due})`;
  if (diff < 0)   return `is overdue – it was due on ${due}`;
  return null;
}

/**
 * Reminders for the assignee's open tasks that are due today or overdue
 * (with `tomorrow`, also those due tomorrow).
 * Each task gets at most one "due today" and one "overdue" reminder per due
 * date: `existing` holds `taskId` → bodies of reminders already sent.
 */
export function dueReminderDrafts(
  recipient: string,
  tasks: readonly { id: string; title: string; status: string; due?: string | null; assignee?: string | null }[],
  existing: ReadonlyMap<string, ReadonlySet<string>>,
  today: string,
  tomorrow = false,
): NotificationDraft[] {
  const drafts: NotificationDraft[] = [];
  for (const t of tasks) {
    if (t.assignee !== recipient || t.status === "done" || !t.due) continue;
    const message = dueReminderMessage(t.due, today, tomorrow);
    if (!message || existing.get(t.id)?.has(message)) continue;
    drafts.push({
      recipient,
      taskId:        t.id,
      taskTitle:     t.title,
      commentAuthor: REMINDER_AUTHOR,
      commentBody:   message,
      kind:          "due",
    });
  }
  return drafts;
}

/**
 * Notifications when `done` (just moved to done) was the last open blocker of
 * other tasks: their assignee learns the task can go on. Tasks that are done
 * themselves, still have another open blocker, have no assignee or are
 * assigned to the actor are skipped.
 */
export function unblockedNotifications(
  done: { id: string; title: string },
  dependents: readonly {
    id: string; title: string; status: string; assignee?: string | null;
    blockers: readonly { id: string; status: string; archived: boolean }[];
  }[],
  actor: string | undefined,
): NotificationDraft[] {
  return dependents
    .filter(d => d.assignee && d.assignee !== actor && d.status !== "done")
    .filter(d => !d.blockers.some(b => b.id !== done.id && !b.archived && b.status !== "done"))
    .map(d => ({
      recipient:     d.assignee!,
      taskId:        d.id,
      taskTitle:     d.title,
      commentAuthor: actor ?? "someone",
      commentBody:   `finished “${done.title}” – nothing blocks this task anymore`,
      kind:          "unblocked" as const,
    }));
}
