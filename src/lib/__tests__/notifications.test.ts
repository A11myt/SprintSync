import { describe, expect, it } from "vitest";
import { ASSIGNED_MESSAGE, assignmentNotification } from "../notifications";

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
