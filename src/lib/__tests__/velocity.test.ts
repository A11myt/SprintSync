import { describe, it, expect } from "vitest";
import { computeVelocity, planningHint } from "../velocity";
import { buildSprintReport, type SprintReport } from "../sprint-report";

function report(id: string, endDate: string, committed: number, completed: number, closedAt = `${endDate}T17:00:00.000Z`): SprintReport {
  const r = buildSprintReport({
    sprint:   { id, title: `Sprint ${id}`, startDate: "2026-01-01", endDate },
    tasks:    [],
    burndown: null,
    closedAt,
    closedBy: "jason",
  });
  return { ...r, committedPoints: committed, completedPoints: completed };
}

describe("computeVelocity", () => {
  it("returns no average without reports", () => {
    const v = computeVelocity([]);
    expect(v.entries).toEqual([]);
    expect(v.average).toBeNull();
    expect(v.basedOn).toBe(0);
  });

  it("sorts by end date and averages the last three sprints", () => {
    const v = computeVelocity([
      report("d", "2026-04-30", 20, 18),
      report("a", "2026-01-31", 10, 100),  // oldest, outside the window
      report("c", "2026-03-31", 20, 20),
      report("b", "2026-02-28", 20, 13),
    ]);
    expect(v.entries.map(e => e.sprintId)).toEqual(["a", "b", "c", "d"]);
    expect(v.basedOn).toBe(3);
    expect(v.average).toBe(17);            // (13 + 20 + 18) / 3
    expect(v.entries[0]).toMatchObject({ title: "Sprint a", committed: 10, completed: 100 });
  });

  it("uses fewer sprints when fewer exist and rounds to one decimal", () => {
    const v = computeVelocity([report("a", "2026-01-31", 10, 10), report("b", "2026-02-28", 10, 11)]);
    expect(v.basedOn).toBe(2);
    expect(v.average).toBe(10.5);
    expect(computeVelocity([report("a", "2026-01-31", 0, 1), report("b", "2026-02-28", 0, 1), report("c", "2026-03-31", 0, 2)]).average).toBe(1.3);
  });

  it("breaks end-date ties by closing time and honours a custom window", () => {
    const v = computeVelocity([
      report("late",  "2026-01-31", 5, 5, "2026-02-02T10:00:00.000Z"),
      report("early", "2026-01-31", 5, 9, "2026-01-30T10:00:00.000Z"),
    ], 1);
    expect(v.entries.map(e => e.sprintId)).toEqual(["early", "late"]);
    expect(v.average).toBe(5);
    expect(v.window).toBe(1);
  });
});

describe("planningHint", () => {
  const velocity = computeVelocity([report("a", "2026-01-31", 20, 20), report("b", "2026-02-28", 20, 20), report("c", "2026-03-31", 20, 20)]);

  it("flags over- and under-commitment relative to the average", () => {
    expect(planningHint(30, velocity)).toMatchObject({ level: "over", ratio: 1.5 });
    expect(planningHint(24, velocity)).toMatchObject({ level: "ok", ratio: 1.2 });
    expect(planningHint(16, velocity)).toMatchObject({ level: "ok", ratio: 0.8 });
    expect(planningHint(10, velocity)).toMatchObject({ level: "under", ratio: 0.5 });
  });

  it("produces a readable sentence", () => {
    expect(planningHint(30, velocity).text).toBe("Planned 30 pts · Ø 20 pts (last 3 sprints)");
    const one = computeVelocity([report("a", "2026-01-31", 1, 1)]);
    expect(planningHint(1, one).text).toBe("Planned 1 pt · Ø 1 pt (last sprint)");
  });

  it("is 'unknown' without history or with a zero average", () => {
    expect(planningHint(8, computeVelocity([]))).toMatchObject({ level: "unknown", ratio: null, text: "Planned 8 pts · no velocity yet" });
    const zero = computeVelocity([report("a", "2026-01-31", 5, 0)]);
    expect(planningHint(8, zero)).toMatchObject({ level: "unknown", ratio: null, average: 0 });
  });
});
