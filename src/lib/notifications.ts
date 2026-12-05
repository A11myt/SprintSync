/**
 * notifications.ts
 * Pure helpers that decide who gets notified about what.
 */

import { findMentions } from "./mentions";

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
