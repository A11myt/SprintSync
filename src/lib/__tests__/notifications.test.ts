import { describe, expect, it } from "vitest";
import { ASSIGNED_MESSAGE, assignmentNotification, commentNotifications } from "../notifications";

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
