import { describe, expect, it } from "vitest";
import { matchesArchiveQuery, restorePlacement, restoreSummary } from "../archive";

describe("restorePlacement", () => {
  it("keeps tasks without sprint unchanged", () => {
    expect(restorePlacement({ status: "todo" }, null)).toEqual({});
    expect(restorePlacement({ status: "done", sprint: null }, undefined)).toEqual({});
  });

  it("keeps tasks of an active or planned sprint where they were", () => {
    expect(restorePlacement({ status: "in-progress", sprint: "s1" }, "active")).toEqual({});
    expect(restorePlacement({ status: "todo", sprint: "s1" }, "planned")).toEqual({});
  });

  it("moves tasks of a closed sprint back to the backlog", () => {
    expect(restorePlacement({ status: "done", sprint: "s1" }, "closed"))
      .toEqual({ status: "backlog", sprint: null });
  });

  it("moves tasks whose sprint no longer exists back to the backlog", () => {
    expect(restorePlacement({ status: "todo", sprint: "gone" }, null))
      .toEqual({ status: "backlog", sprint: null });
  });
});

describe("matchesArchiveQuery", () => {
  const task = { title: "Fix Login Redirect", tags: ["auth", "bug"], assignee: "jason" };

  it("matches everything for an empty query", () => {
    expect(matchesArchiveQuery(task, "   ")).toBe(true);
  });

  it("matches title case-insensitively", () => {
    expect(matchesArchiveQuery(task, "login")).toBe(true);
    expect(matchesArchiveQuery(task, "logout")).toBe(false);
  });

  it("matches tags with or without #, and the assignee", () => {
    expect(matchesArchiveQuery(task, "#bug")).toBe(true);
    expect(matchesArchiveQuery(task, "auth")).toBe(true);
    expect(matchesArchiveQuery(task, "@jason")).toBe(true);
  });

  it("requires all terms", () => {
    expect(matchesArchiveQuery(task, "redirect #auth")).toBe(true);
    expect(matchesArchiveQuery(task, "redirect #ui")).toBe(false);
  });

  it("copes with missing tags/assignee", () => {
    expect(matchesArchiveQuery({ title: "Plain" }, "plain")).toBe(true);
    expect(matchesArchiveQuery({ title: "Plain", tags: null, assignee: null }, "#x")).toBe(false);
  });
});

describe("restoreSummary", () => {
  it("counts restored tasks with correct plural", () => {
    expect(restoreSummary(1, 0)).toBe("1 task restored.");
    expect(restoreSummary(3, 0)).toBe("3 tasks restored.");
  });

  it("mentions tasks that went to the backlog", () => {
    expect(restoreSummary(3, 1)).toBe("3 tasks restored – 1 went to the backlog (sprint closed).");
  });

  it("says so when all went to the backlog", () => {
    expect(restoreSummary(2, 2)).toBe("2 tasks restored to the backlog (sprint closed).");
    expect(restoreSummary(1, 1)).toBe("1 task restored to the backlog (sprint closed).");
  });
});
