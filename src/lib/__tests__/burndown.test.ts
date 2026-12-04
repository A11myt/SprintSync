import { describe, expect, it } from "vitest";
import { computeBurndown, MAX_SPRINT_DAYS, sprintDays, type BurndownEvent, type BurndownTask } from "../burndown";

const task = (id: string, over: Partial<BurndownTask> = {}): BurndownTask => ({
  id, sprint: "s1", status: "todo", estimate: 3, archived: false, created: "2026-11-20T09:00:00Z", ...over,
});
const ev = (taskId: string, created: string, field: string, fromValue: string | null, toValue: string | null): BurndownEvent =>
  ({ taskId, created, field, fromValue, toValue });

const base = {
  sprintId: "s1", startDate: "2026-12-01", endDate: "2026-12-05",
  now: "2026-12-03T12:00:00Z", logStart: "2026-11-01T00:00:00Z",
};

describe("sprintDays", () => {
  it("lists every day inclusive and rejects invalid ranges", () => {
    expect(sprintDays("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(sprintDays("2026-12-05", "2026-12-01")).toEqual([]);
    expect(sprintDays("", "2026-12-01")).toEqual([]);
    expect(sprintDays("2026-01-01", "2030-01-01")).toHaveLength(MAX_SPRINT_DAYS);
  });
});

describe("computeBurndown", () => {
  it("returns null without valid sprint dates", () => {
    expect(computeBurndown({ ...base, startDate: "", tasks: [], events: [] })).toBeNull();
  });

  it("replays status changes backwards per day and stops at now", () => {
    const tasks = [task("a", { status: "done" }), task("b", { status: "done", estimate: 5 }), task("c", { estimate: null })];
    const events = [
      ev("a", "2026-12-02T10:00:00Z", "status", "in-progress", "done"),
      ev("b", "2026-12-03T08:00:00Z", "status", "todo", "done"),
    ];
    const bd = computeBurndown({ ...base, tasks, events })!;
    expect(bd.approximate).toBe(false);
    expect(bd.committed).toBe(8);
    expect(bd.days.map(d => d.remaining)).toEqual([8, 5, 0, null, null]);
    expect(bd.days.map(d => d.remainingTasks)).toEqual([3, 2, 1, null, null]);
    expect(bd.days.map(d => d.scopeTasks)).toEqual([3, 3, 3, null, null]);
    expect(bd.days.map(d => d.ideal)).toEqual([8, 6, 4, 2, 0]);
  });

  it("tracks scope changes: tasks added, removed, created and re-estimated mid-sprint", () => {
    const tasks = [
      task("added",   {}),                                        // moved into sprint on day 2
      task("removed", { sprint: null, status: "backlog" }),       // moved out on day 2
      task("new",     { created: "2026-12-02T15:00:00Z", estimate: 2 }),
      task("resized", { estimate: 8 }),
    ];
    const events = [
      ev("added",   "2026-12-02T09:00:00Z", "sprint",   null, "s1"),
      ev("removed", "2026-12-02T09:00:00Z", "sprint",   "s1", null),
      ev("removed", "2026-12-02T09:00:00Z", "status",   "todo", "backlog"),
      ev("new",     "2026-12-02T15:00:00Z", "created",  null, null),
      ev("resized", "2026-12-02T16:00:00Z", "estimate", "3", "8"),
    ];
    const bd = computeBurndown({ ...base, tasks, events })!;
    expect(bd.days[0]).toMatchObject({ scope: 6, scopeTasks: 2, remaining: 6 });   // removed + resized(3)
    expect(bd.days[1]).toMatchObject({ scope: 13, scopeTasks: 3, remaining: 13 }); // added 3 + new 2 + resized 8
  });

  it("ignores archived tasks and counts them before archiving", () => {
    const tasks = [task("x", { archived: true })];
    const events = [ev("x", "2026-12-02T12:00:00Z", "archived", "false", "true")];
    const bd = computeBurndown({ ...base, tasks, events })!;
    expect(bd.days.slice(0, 3).map(d => d.scope)).toEqual([3, 0, 0]);
  });

  it("flags sprints that started before the activity log", () => {
    const tasks = [task("a")];
    expect(computeBurndown({ ...base, tasks, events: [], logStart: "2026-12-02T00:00:00Z" })!.approximate).toBe(true);
    expect(computeBurndown({ ...base, tasks, events: [], logStart: null })!.approximate).toBe(true);
  });

  it("measures the first day even if the sprint starts in the future", () => {
    const bd = computeBurndown({ ...base, now: "2026-11-28T00:00:00Z", tasks: [task("a")], events: [] })!;
    expect(bd.days.map(d => d.remaining)).toEqual([3, null, null, null, null]);
  });
});
