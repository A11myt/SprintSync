/**
 * notifications.ts
 * Pure helpers that decide who gets notified about what.
 */

import { findMentions } from "./mentions";
import { parseTaskIds } from "./bulk-plan";
import type { Result } from "./validation";

export const ASSIGNED_MESSAGE = "assigned this task to you";

export interface NotificationDraft {
  recipient:     string;
  taskId:        string;
  taskTitle:     string;
  commentAuthor: string;
  commentBody:   string;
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
  const recipients = [task.assignee, task.createdBy, ...findMentions(body, users)]
    .filter((u): u is string => !!u && u !== author);
  return [...new Set(recipients)].map(recipient => ({
    recipient,
    taskId:        task.id,
    taskTitle:     task.title,
    commentAuthor: author,
    commentBody:   body,
  }));
}

// ─── Reading side ─────────────────────────────────────────────

/** Window event: tells the bell in AppLayout to reload its unread count right away. */
export const NOTIFICATIONS_CHANGED_EVENT = "sprintsync:notifications-changed";

export type NotificationKind = "assigned" | "mention" | "comment";

/**
 * What a stored notification is about, derived without a schema change:
 * the assignment message marks an assignment; a comment that @mentions the
 * recipient (only known usernames count, see mentions.ts) is a mention;
 * everything else is a comment on a task the recipient assigned/created.
 */
export function notificationKind(
  n: { commentBody: string },
  recipient: string | null | undefined,
  users: readonly string[],
): NotificationKind {
  if (n.commentBody === ASSIGNED_MESSAGE) return "assigned";
  if (recipient && findMentions(n.commentBody, users).includes(recipient)) return "mention";
  return "comment";
}

/** Short label for the notification list, e.g. "mentioned you". */
export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  assigned: "assigned you",
  mention:  "mentioned you",
  comment:  "commented",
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
