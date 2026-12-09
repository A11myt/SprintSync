/**
 * Per-user notification preferences (pure, no DB/Next imports; see
 * __tests__/notification-prefs.test.ts). Users can switch off single kinds on
 * /account; switched-off notifications are not created at all.
 */
import {
  NOTIFICATION_KINDS, isNotificationKind, type NotificationKind, type NotificationDraft,
} from "./notifications";

/** What each kind means, for the settings page (same order as NOTIFICATION_KINDS). */
export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, { label: string; desc: string }> = {
  assigned:  { label: "Assigned to me",  desc: "Someone else assigns a task to you." },
  mention:   { label: "Mentions",        desc: "Someone writes @you in a comment." },
  comment:   { label: "Comments",        desc: "New comment on a task you are assigned to or created." },
  unblocked: { label: "Unblocked",       desc: "The last open blocker of your task is done." },
  due:       { label: "Due reminders",   desc: "Your open task is due today or overdue (if enabled by the admin)." },
};

export type MutedCheck = { ok: true; value: NotificationKind[] } | { ok: false; error: string };

/** Validates a `mutedNotifications` list: known kinds only, duplicates removed, stable order. */
export function parseMutedKinds(input: unknown): MutedCheck {
  if (!Array.isArray(input)) return { ok: false, error: "mutedNotifications must be an array" };
  const unknown = input.filter(k => !isNotificationKind(k));
  if (unknown.length > 0) {
    return { ok: false, error: `Unknown notification kinds: ${unknown.map(String).join(", ")}` };
  }
  return { ok: true, value: NOTIFICATION_KINDS.filter(k => input.includes(k)) };
}

/** Stored value → muted kinds; unknown/old entries are ignored. */
export function storedMutedKinds(stored: unknown): Set<NotificationKind> {
  return new Set(Array.isArray(stored) ? stored.filter(isNotificationKind) : []);
}

/**
 * Drops drafts whose recipient muted that kind. Recipients missing from
 * `mutedBy` (e.g. assignee strings without a user) keep everything.
 */
export function withoutMuted<T extends Pick<NotificationDraft, "recipient" | "kind">>(
  drafts: readonly T[],
  mutedBy: ReadonlyMap<string, ReadonlySet<NotificationKind>>,
): T[] {
  return drafts.filter(d => !mutedBy.get(d.recipient)?.has(d.kind));
}
