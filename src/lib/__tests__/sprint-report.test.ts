import { describe, expect, it } from "vitest";
import { buildSprintReport, newlyClosedSprintIds, parseSprintReport, SPRINT_REPORT_VERSION, type SprintReportTask } from "../sprint-report";
import type { Burndown } from "../burndown";

const t = (id: string, status: string, estimate: number | null, title = id): SprintReportTask =>
  ({ id, title, status, estimate, assignee: null });

const sprint = { id: "sprint-1", title: "Sprint 1", goal: "Ship", startDate: "2026-12-01", endDate: "2026-12-05" };
const burndown = (committed: number): Burndown => ({ sprintId: "sprint-1", committed, approximate: false, days: [] });

describe("buildSprintReport", () => {
  it("splits completed and carried-over work and compares with the commitment", () => {
    const r = buildSprintReport({
      sprint,
      tasks: [t("a", "done", 3), t("b", "done", 5), t("c", "todo", 2), t("d", "review", null)],
      burndown: burndown(8),
      closedAt: "2026-12-05T17:00:00Z",
      closedBy: "jason",
    });
    expect(r).toMatchObject({
      version: SPRINT_REPORT_VERSION, sprintId: "sprint-1", sprintTitle: "Sprint 1", goal: "Ship",
      closedBy: "jason", committedPoints: 8, completedPoints: 8, completedTasks: 2,
      carriedOverPoints: 2, carriedOverTasks: 2, scopeChange: 2, completionRate: 1,
    });
    expect(r.completed.map(x => x.id)).toEqual(["b", "a"]);      // most points first
    expect(r.carriedOver.map(x => x.id)).toEqual(["c", "d"]);
  });

  it("falls back to the points at close without a burndown", () => {
    const r = buildSprintReport({
      sprint, tasks: [t("a", "done", 2), t("b", "todo", 4)], burndown: null,
      closedAt: "2026-12-05T17:00:00Z", closedBy: undefined,
    });
    expect(r).toMatchObject({ committedPoints: 6, scopeChange: 0, completionRate: 0.33, closedBy: null, burndown: null });
  });

  it("has no completion rate when nothing was committed", () => {
    const r = buildSprintReport({ sprint, tasks: [], burndown: burndown(0), closedAt: "x", closedBy: null });
    expect(r.completionRate).toBeNull();
  });
});

describe("parseSprintReport", () => {
  it("accepts what buildSprintReport produces (after a JSON round trip)", () => {
    const r = buildSprintReport({ sprint, tasks: [t("a", "done", 1)], burndown: null, closedAt: "x", closedBy: null });
    expect(parseSprintReport(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it("rejects unknown versions and broken rows", () => {
    expect(parseSprintReport(null)).toBeNull();
    expect(parseSprintReport("x")).toBeNull();
    expect(parseSprintReport({ version: 99, sprintId: "s" })).toBeNull();
    expect(parseSprintReport({ version: SPRINT_REPORT_VERSION, sprintId: "s", committedPoints: "8" })).toBeNull();
  });
});

describe("newlyClosedSprintIds", () => {
  it("returns sprints that the payload closes, ignoring ones already closed", () => {
    const before = new Map([["a", "active"], ["b", "closed"], ["c", "planned"]]);
    expect(newlyClosedSprintIds(before, [
      { id: "a", status: "closed" },   // active → closed
      { id: "b", status: "closed" },   // already closed
      { id: "c", status: "active" },   // not closed
      { id: "new", status: "closed" }, // created as closed
    ])).toEqual(["a", "new"]);
  });

  it("uses the last entry when a sprint appears twice", () => {
    const before = new Map([["a", "active"]]);
    expect(newlyClosedSprintIds(before, [{ id: "a", status: "closed" }, { id: "a", status: "active" }])).toEqual([]);
    expect(newlyClosedSprintIds(before, [{ id: "a", status: "active" }, { id: "a", status: "closed" }])).toEqual(["a"]);
  });
});
