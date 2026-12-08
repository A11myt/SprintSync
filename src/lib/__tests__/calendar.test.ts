import { describe, expect, it } from "vitest";
import { addMonths, isMonth, monthGrid, overdueTasks, sprintSpans, tasksByDay, undatedTasks, weekday } from "../calendar";

describe("month helpers", () => {
  it("shifts months across years", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-05", -17)).toBe("2024-12");
  });

  it("validates months", () => {
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-1")).toBe(false);
  });

  it("knows ISO weekdays", () => {
    expect(weekday("2026-12-07")).toBe(0); // Monday
    expect(weekday("2026-12-13")).toBe(6); // Sunday
  });
});

describe("monthGrid", () => {
  it("covers the month in Monday-based weeks", () => {
    const grid = monthGrid("2026-12"); // 1st is a Tuesday, 31st a Thursday
    expect(grid).toHaveLength(5);
    expect(grid[0][0]).toBe("2026-11-30");
    expect(grid[0][1]).toBe("2026-12-01");
    expect(grid[4][6]).toBe("2027-01-03");
    expect(grid.every(w => w.length === 7)).toBe(true);
  });

  it("handles months starting on Monday", () => {
    const grid = monthGrid("2027-02"); // Feb 1st 2027 is a Monday, 28 days
    expect(grid).toHaveLength(4);
    expect(grid[0][0]).toBe("2027-02-01");
    expect(grid[3][6]).toBe("2027-02-28");
  });
});

describe("tasksByDay", () => {
  it("groups by due day, sorted by priority then title, skipping invalid days", () => {
    const map = tasksByDay([
      { title: "b", due: "2026-12-08", priority: "low" },
      { title: "a", due: "2026-12-08", priority: "low" },
      { title: "c", due: "2026-12-08", priority: "urgent" },
      { title: "x", due: null },
      { title: "y", due: "soon" },
    ]);
    expect([...map.keys()]).toEqual(["2026-12-08"]);
    expect(map.get("2026-12-08")!.map(t => t.title)).toEqual(["c", "a", "b"]);
  });
});

describe("sprintSpans", () => {
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
  const sprint = (id: string, startDate: string, endDate: string) => ({ id, title: id, status: "active", startDate, endDate });

  it("clips sprints to the week and marks start/end", () => {
    const spans = sprintSpans(week, [
      sprint("inside", "2026-12-08", "2026-12-10"),
      sprint("over",   "2026-12-01", "2026-12-20"),
      sprint("before", "2026-11-01", "2026-12-06"),
      sprint("nodate", "", ""),
    ]);
    expect(spans).toEqual([
      { id: "over",   title: "over",   status: "active", from: 0, to: 6, starts: false, ends: false },
      { id: "inside", title: "inside", status: "active", from: 1, to: 3, starts: true,  ends: true  },
    ]);
  });

  it("treats a missing or earlier end date as a one-day sprint", () => {
    const spans = sprintSpans(week, [sprint("a", "2026-12-09", ""), sprint("b", "2026-12-10", "2026-12-01")]);
    expect(spans.map(s => [s.id, s.from, s.to])).toEqual([["a", 2, 2], ["b", 3, 3]]);
  });
});

describe("side lists", () => {
  const tasks = [
    { title: "open",   status: "todo",    sprint: "s1", due: null },
    { title: "other",  status: "backlog", sprint: null, due: "" },
    { title: "done",   status: "done",    sprint: "s1", due: null },
    { title: "dated",  status: "todo",    sprint: "s1", due: "2026-12-01" },
    { title: "older",  status: "review",  sprint: "s1", due: "2026-11-20" },
    { title: "closed", status: "done",    sprint: "s1", due: "2026-11-01" },
  ];

  it("lists open undated tasks, optionally of one sprint", () => {
    expect(undatedTasks(tasks).map(t => t.title)).toEqual(["open", "other"]);
    expect(undatedTasks(tasks, "s1").map(t => t.title)).toEqual(["open"]);
  });

  it("lists open overdue tasks oldest first", () => {
    expect(overdueTasks(tasks, "2026-12-08").map(t => t.title)).toEqual(["older", "dated"]);
  });
});
