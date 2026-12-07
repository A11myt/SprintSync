/**
 * notifications.ts
 * Pure helpers that decide who gets notified about what.
 */

import { findMentions } from "./mentions";
import { parseTaskIds } from "./bulk-plan";
import type { Result } from "./validation";

export const ASSIGNED_MESSAGE = "assigned this task to you";

export type NotificationKind = "assigned" | "mention" | "comment" | "unblocked";

export const NOTIFICATION_KINDS: readonly NotificationKind[] = ["assigned", "mention", "comment", "unblocked"];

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
  | { mode: "count" }
  | { mode: "list"; before: string | null };

/**
 * Query of GET /api/notifications:
 * - none                → newest page (array, unchanged for existing clients)
 * - `?before=<id>`      → the next older page after that notification
 * - `?count=unread`     → `{ unread: number }` over *all* notifications (bell)
 */
export function parseNotificationQuery(params: URLSearchParams): Result<NotificationQuery> {
  const count  = params.get("count");
  const before = params.get("before");
  if (count !== null) {
    if (count !== "unread") return { ok: false, errors: ['count must be "unread"'] };
    if (before !== null)    return { ok: false, errors: ["count and before cannot be combined"] };
    return { ok: true, value: { mode: "count" } };
  }
  if (before === null) return { ok: true, value: { mode: "list", before: null } };
  const id = before.trim();
  if (!id || id.length > 100) return { ok: false, errors: ["before must be a notification id"] };
  return { ok: true, value: { mode: "list", before: id } };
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
