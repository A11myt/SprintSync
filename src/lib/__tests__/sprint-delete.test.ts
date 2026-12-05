import { describe, it, expect } from "vitest";
import { sprintDeleteBlocker, detachFromDeletedSprint } from "../sprint-delete";
import { canDelete } from "../permissions";

describe("sprintDeleteBlocker", () => {
  it("allows planned sprints", () => {
    expect(sprintDeleteBlocker("planned")).toBeNull();
  });
  it("blocks active and closed sprints", () => {
    expect(sprintDeleteBlocker("active")).toMatch(/close the sprint/);
    expect(sprintDeleteBlocker("closed")).toMatch(/report/);
  });
  it("blocks unknown status values", () => {
    expect(sprintDeleteBlocker("whatever")).not.toBeNull();
  });
});

describe("detachFromDeletedSprint", () => {
  it("sends open tasks back to the backlog", () => {
    expect(detachFromDeletedSprint({ status: "in-progress" })).toEqual({ sprint: null, status: "backlog" });
    expect(detachFromDeletedSprint({ status: "todo" })).toEqual({ sprint: null, status: "backlog" });
    expect(detachFromDeletedSprint({ status: "backlog" })).toEqual({ sprint: null, status: "backlog" });
  });
  it("keeps done and archived tasks' status", () => {
    expect(detachFromDeletedSprint({ status: "done" })).toEqual({ sprint: null });
    expect(detachFromDeletedSprint({ status: "todo", archived: true })).toEqual({ sprint: null });
  });
});

describe("canDelete", () => {
  it("is granted to admins and the canDelete permission", () => {
    expect(canDelete({ role: "admin" })).toBe(true);
    expect(canDelete({ role: "member", permissions: ["canDelete"] })).toBe(true);
  });
  it("is denied otherwise", () => {
    expect(canDelete({ role: "member", permissions: [] })).toBe(false);
    expect(canDelete({ role: "member" })).toBe(false);
    expect(canDelete(null)).toBe(false);
  });
});
