import { describe, expect, it } from "vitest";
import {
  ASSIGNED_MESSAGE, assignmentNotification, commentNotifications, notificationKind, parseMarkRead,
  parseNotificationQuery, unblockedNotifications,
  dueReminderDrafts, dueReminderMessage, reminderDay, REMINDER_AUTHOR,
} from "../notifications";

const task = { id: "t1", title: "Fix login", assignee: "anna" };

describe("assignmentNotification", () => {
  it("notifies the assignee about who assigned the task", () => {
    expect(assignmentNotification(task, "jason")).toEqual({
      recipient: "anna", taskId: "t1", taskTitle: "Fix login",
      commentAuthor: "jason", commentBody: ASSIGNED_MESSAGE, kind: "assigned",
    });
  });

  it("does nothing for self-assignment, unassigned tasks or unknown actors", () => {
    expect(assignmentNotification(task, "anna")).toBeNull();
    expect(assignmentNotification({ ...task, assignee: undefined }, "jason")).toBeNull();
    expect(assignmentNotification({ ...task, assignee: null }, "jason")).toBeNull();
    expect(assignmentNotification(task, undefined)).toBeNull();
  });
});

describe("commentNotifications", () => {
  const users = ["anna", "jason", "cleo", "dan"];
  const t = { id: "t1", title: "Fix login", assignee: "anna", createdBy: "jason" };

  it("notifies assignee, creator and mentioned users once each", () => {
    const drafts = commentNotifications(t, "cleo", "@dan @anna please look", users);
    expect(drafts.map(d => d.recipient)).toEqual(["anna", "jason", "dan"]);
    expect(drafts[0]).toEqual({
      recipient: "anna", taskId: "t1", taskTitle: "Fix login",
      commentAuthor: "cleo", commentBody: "@dan @anna please look", kind: "mention",
    });
  });

  it("stores the kind: mention for mentioned people, comment for the rest", () => {
    const drafts = commentNotifications(t, "cleo", "@dan please look", users);
    expect(drafts.map(d => [d.recipient, d.kind])).toEqual([
      ["anna", "comment"], ["jason", "comment"], ["dan", "mention"],
    ]);
  });

  it("never notifies the author, even when they mention themselves", () => {
    const drafts = commentNotifications(t, "jason", "note to self @jason", users);
    expect(drafts.map(d => d.recipient)).toEqual(["anna"]);
  });

  it("ignores mentions of unknown users", () => {
    const drafts = commentNotifications({ id: "t1", title: "x" }, "cleo", "@ghost hi", users);
    expect(drafts).toEqual([]);
  });
});

describe("notificationKind", () => {
  const users = ["anna", "anna maria", "jason"];

  it("recognises assignments by their message", () => {
    expect(notificationKind({ commentBody: ASSIGNED_MESSAGE }, "anna", users)).toBe("assigned");
  });

  it("is a mention only when the recipient is mentioned", () => {
    expect(notificationKind({ commentBody: "ping @anna." }, "anna", users)).toBe("mention");
    expect(notificationKind({ commentBody: "ping @ANNA" }, "anna", users)).toBe("mention");
    expect(notificationKind({ commentBody: "ping @jason" }, "anna", users)).toBe("comment");
    // The longer username wins – "@anna maria" does not mention "anna".
    expect(notificationKind({ commentBody: "@anna maria see this" }, "anna", users)).toBe("comment");
    expect(notificationKind({ commentBody: "@anna maria see this" }, "anna maria", users)).toBe("mention");
    expect(notificationKind({ commentBody: "mail anna@example.com" }, "anna", users)).toBe("comment");
  });

  it("prefers the stored kind over the text", () => {
    // The exact assignment text written as a comment is no longer misread.
    expect(notificationKind({ commentBody: ASSIGNED_MESSAGE, kind: "comment" }, "anna", users)).toBe("comment");
    expect(notificationKind({ commentBody: "no mention", kind: "mention" }, "anna", users)).toBe("mention");
  });

  it("derives the kind from the text for old rows (null or unknown kind)", () => {
    expect(notificationKind({ commentBody: ASSIGNED_MESSAGE, kind: null }, "anna", users)).toBe("assigned");
    expect(notificationKind({ commentBody: "ping @anna", kind: "bogus" }, "anna", users)).toBe("mention");
  });

  it("falls back to comment without a recipient", () => {
    expect(notificationKind({ commentBody: "@anna" }, undefined, users)).toBe("comment");
  });
});

describe("parseMarkRead", () => {
  it("treats a missing body, {} and ids: null as 'all'", () => {
    for (const body of [undefined, null, {}, { ids: null }]) {
      expect(parseMarkRead(body)).toEqual({ ok: true, value: { ids: null } });
    }
  });

  it("returns trimmed unique ids", () => {
    expect(parseMarkRead({ ids: ["a", " b", "a"] })).toEqual({ ok: true, value: { ids: ["a", "b"] } });
  });

  it("rejects bad shapes", () => {
    for (const body of [[], "x", 1, { ids: [] }, { ids: [""] }, { ids: "a" }, { ids: [1] }]) {
      expect(parseMarkRead(body).ok).toBe(false);
    }
  });
});

describe("parseNotificationQuery", () => {
  const q = (s: string) => parseNotificationQuery(new URLSearchParams(s));

  it("lists the newest page without parameters", () => {
    expect(q("")).toEqual({ ok: true, value: { mode: "list", before: null, today: null } });
  });

  it("pages after a trimmed id", () => {
    expect(q("before=%20n1%20")).toEqual({ ok: true, value: { mode: "list", before: "n1", today: null } });
  });

  it("returns the unread count", () => {
    expect(q("count=unread")).toEqual({ ok: true, value: { mode: "count", today: null } });
  });

  it("rejects unknown counts, empty or overlong ids and mixed modes", () => {
    for (const s of ["count=all", "count=", "before=", "before=%20", `before=${"x".repeat(101)}`, "count=unread&before=n1"]) {
      expect(q(s).ok).toBe(false);
    }
  });
});

describe("unblockedNotifications", () => {
  const done = { id: "b1", title: "Set up DB" };
  const dep = (id: string, assignee: string | null, blockers: { id: string; status: string; archived?: boolean }[], status = "todo") =>
    ({ id, title: id.toUpperCase(), status, assignee, blockers: blockers.map(b => ({ archived: false, ...b })) });

  it("notifies the assignee when the finished task was the last open blocker", () => {
    const drafts = unblockedNotifications(done, [
      dep("t1", "anna", [{ id: "b1", status: "done" }, { id: "b2", status: "done" }, { id: "b3", status: "todo", archived: true }]),
    ], "jason");
    expect(drafts).toEqual([{
      recipient: "anna", taskId: "t1", taskTitle: "T1", commentAuthor: "jason",
      commentBody: "finished “Set up DB” – nothing blocks this task anymore", kind: "unblocked",
    }]);
  });

  it("skips tasks with another open blocker, no assignee, the actor as assignee, or done tasks", () => {
    expect(unblockedNotifications(done, [
      dep("t1", "anna", [{ id: "b1", status: "done" }, { id: "b2", status: "review" }]),
      dep("t2", null,   [{ id: "b1", status: "done" }]),
      dep("t3", "jason", [{ id: "b1", status: "done" }]),
      dep("t4", "anna", [{ id: "b1", status: "done" }], "done"),
    ], "jason")).toEqual([]);
  });
});

describe("due reminders", () => {
  const now = new Date("2026-12-08T10:00:00Z");

  it("accepts the client's day only within one day of the server's UTC date", () => {
    expect(reminderDay("2026-12-08", now)).toBe("2026-12-08");
    expect(reminderDay("2026-12-09", now)).toBe("2026-12-09");
    expect(reminderDay("2026-12-07", now)).toBe("2026-12-07");
    expect(reminderDay("2026-12-10", now)).toBeNull();
    expect(reminderDay("tomorrow", now)).toBeNull();
  });

  it("passes today to both query modes and rejects bad days", () => {
    const q = (s: string) => parseNotificationQuery(new URLSearchParams(s), now);
    expect(q("count=unread&today=2026-12-08")).toEqual({ ok: true, value: { mode: "count", today: "2026-12-08" } });
    expect(q("today=2026-12-09")).toEqual({ ok: true, value: { mode: "list", before: null, today: "2026-12-09" } });
    expect(q("count=unread&today=2027-01-01").ok).toBe(false);
    expect(q("today=").ok).toBe(false);
  });

  it("words the message by due state", () => {
    expect(dueReminderMessage("2026-12-08", "2026-12-08")).toBe("is due today (2026-12-08)");
    expect(dueReminderMessage("2026-12-05", "2026-12-08")).toBe("is overdue – it was due on 2026-12-05");
    expect(dueReminderMessage("2026-12-09", "2026-12-08")).toBeNull();
    expect(dueReminderMessage("bad", "2026-12-08")).toBeNull();
  });

  it("warns the day before only when asked to", () => {
    expect(dueReminderMessage("2026-12-09", "2026-12-08", true)).toBe("is due tomorrow (2026-12-09)");
    expect(dueReminderMessage("2026-12-10", "2026-12-08", true)).toBeNull();
    expect(dueReminderMessage("2026-12-08", "2026-12-08", true)).toBe("is due today (2026-12-08)");
  });

  const tasks = [
    { id: "a", title: "A", status: "todo",   due: "2026-12-08", assignee: "anna" },
    { id: "b", title: "B", status: "review", due: "2026-12-01", assignee: "anna" },
    { id: "c", title: "C", status: "done",   due: "2026-12-01", assignee: "anna" },
    { id: "d", title: "D", status: "todo",   due: "2026-12-20", assignee: "anna" },
    { id: "e", title: "E", status: "todo",   due: "2026-12-08", assignee: "ben" },
    { id: "f", title: "F", status: "todo",   due: null,         assignee: "anna" },
  ];

  it("reminds the assignee of open tasks due today or overdue", () => {
    const drafts = dueReminderDrafts("anna", tasks, new Map(), "2026-12-08");
    expect(drafts.map(d => d.taskId)).toEqual(["a", "b"]);
    expect(drafts[0]).toEqual({
      recipient: "anna", taskId: "a", taskTitle: "A", commentAuthor: REMINDER_AUTHOR,
      commentBody: "is due today (2026-12-08)", kind: "due",
    });
  });

  it("sends each reminder only once, but again for a new state or a moved date", () => {
    const sent = new Map([
      ["a", new Set(["is due today (2026-12-08)"])],
      ["b", new Set(["is overdue – it was due on 2026-11-30"])],
    ]);
    expect(dueReminderDrafts("anna", tasks, sent, "2026-12-08").map(d => d.taskId)).toEqual(["b"]);
    // With the opt-in, a task due tomorrow gets its own (earlier) reminder.
    expect(dueReminderDrafts("anna", tasks, sent, "2026-12-19", true).map(d => d.commentBody))
      .toEqual(["is overdue – it was due on 2026-12-08", "is overdue – it was due on 2026-12-01", "is due tomorrow (2026-12-20)"]);
    // Next day: "a" is now overdue → one more reminder.
    expect(dueReminderDrafts("anna", tasks, sent, "2026-12-09").map(d => d.commentBody))
      .toEqual(["is overdue – it was due on 2026-12-08", "is overdue – it was due on 2026-12-01"]);
  });
});
