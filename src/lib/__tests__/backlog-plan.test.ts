import { describe, it, expect } from "vitest";
import { matchesSprintFilter, plannableSprints, plannedPoints, NO_SPRINT } from "../backlog-plan";

describe("matchesSprintFilter", () => {
  it("empty filter matches everything", () => {
    expect(matchesSprintFilter({ sprint: "S1" }, "")).toBe(true);
    expect(matchesSprintFilter({}, "")).toBe(true);
  });

  it("NO_SPRINT matches only tasks without a sprint", () => {
    expect(matchesSprintFilter({}, NO_SPRINT)).toBe(true);
    expect(matchesSprintFilter({ sprint: "S1" }, NO_SPRINT)).toBe(false);
  });

  it("a sprint id matches only that sprint", () => {
    expect(matchesSprintFilter({ sprint: "S1" }, "S1")).toBe(true);
    expect(matchesSprintFilter({ sprint: "S2" }, "S1")).toBe(false);
    expect(matchesSprintFilter({}, "S1")).toBe(false);
  });
});

describe("plannableSprints", () => {
  const s = (id: string, status: "planned" | "active" | "closed", startDate = "") =>
    ({ id, title: `Sprint ${id}`, status, startDate });

  it("drops closed sprints and puts the active one first, then by start date", () => {
    const out = plannableSprints([
      s("c", "closed", "2026-01-01"),
      s("p2", "planned", "2026-03-01"),
      s("nodate", "planned"),
      s("p1", "planned", "2026-02-01"),
      s("a", "active", "2026-01-15"),
    ]);
    expect(out.map(x => x.id)).toEqual(["a", "p1", "p2", "nodate"]);
  });

  it("does not mutate the input", () => {
    const input = [s("p2", "planned", "2026-03-01"), s("a", "active")];
    plannableSprints(input);
    expect(input.map(x => x.id)).toEqual(["p2", "a"]);
  });
});

describe("plannedPoints", () => {
  it("sums estimates of tasks in the sprint, missing estimates count 0", () => {
    const tasks = [
      { sprint: "S1", estimate: 3 },
      { sprint: "S1" },
      { sprint: "S1", estimate: 5 },
      { sprint: "S2", estimate: 8 },
      { estimate: 13 },
    ];
    expect(plannedPoints(tasks, "S1")).toBe(8);
    expect(plannedPoints(tasks, "S3")).toBe(0);
  });
});
