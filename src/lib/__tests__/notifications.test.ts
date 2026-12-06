import { describe, expect, it } from "vitest";
import {
  ASSIGNED_MESSAGE, assignmentNotification, commentNotifications, notificationKind, parseMarkRead,
} from "../notifications";

const task = { id: "t1", title: "Fix login", assignee: "anna" };

describe("assignmentNotification", () => {
  it("notifies the assignee about who assigned the task", () => {
    expect(assignmentNotification(task, "jason")).toEqual({
      recipient: "anna", taskId: "t1", taskTitle: "Fix login",
      commentAuthor: "jason", commentBody: ASSIGNED_MESSAGE,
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
      commentAuthor: "cleo", commentBody: "@dan @anna please look",
    });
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
