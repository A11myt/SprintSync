/**
 * notifications.ts
 * Pure helpers that decide who gets notified about what.
 */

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
