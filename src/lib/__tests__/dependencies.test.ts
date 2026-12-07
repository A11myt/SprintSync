import { describe, it, expect } from "vitest";
import {
  MAX_BLOCKERS, addDependencyProblem, blockersByTask, findCycle, planSyncDependencies, applyDependencyView, blockedMoveWarning, blockerCandidates, openBlockersOf, blockedTaskIds, dependencyView, isBlocked, isOpenBlocker, parseBlockerId,
  type DependencyEdge, type DependencyTask,
} from "../dependencies";

const e = (blockerId: string, blockedId: string): DependencyEdge => ({ blockerId, blockedId });
const t = (id: string, status = "todo", archived = false): DependencyTask => ({ id, title: id.toUpperCase(), status, archived });

describe("isOpenBlocker / isBlocked", () => {
  it("counts only blockers that are neither done nor archived", () => {
    expect(isOpenBlocker(t("a"))).toBe(true);
    expect(isOpenBlocker(t("a", "review"))).toBe(true);
    expect(isOpenBlocker(t("a", "done"))).toBe(false);
    expect(isOpenBlocker(t("a", "todo", true))).toBe(false);
    expect(isBlocked([])).toBe(false);
    expect(isBlocked([t("a", "done"), t("b", "backlog", true)])).toBe(false);
    expect(isBlocked([t("a", "done"), t("b")])).toBe(true);
  });
});

describe("addDependencyProblem", () => {
  const edges = [e("a", "b"), e("b", "c")]; // a blocks b blocks c

  it("accepts a new, acyclic link", () => {
    expect(addDependencyProblem("c", "a", edges)).toBeNull(); // a also blocks c directly
    expect(addDependencyProblem("d", "c", edges)).toBeNull();
  });

  it("refuses self-links and duplicates", () => {
    expect(addDependencyProblem("a", "a", edges)).toBe("self");
    expect(addDependencyProblem("b", "a", edges)).toBe("duplicate");
  });

  it("refuses direct and transitive cycles", () => {
    expect(addDependencyProblem("a", "b", edges)).toBe("cycle"); // b blocked by a → a blocked by b
    expect(addDependencyProblem("a", "c", edges)).toBe("cycle"); // a → b → c → a
  });

  it("handles diamonds and existing cycles in the data without looping", () => {
    const diamond = [e("a", "b"), e("a", "c"), e("b", "d"), e("c", "d")];
    expect(addDependencyProblem("a", "d", diamond)).toBe("cycle");
    expect(addDependencyProblem("d", "x", diamond)).toBeNull();
    const looped = [e("x", "y"), e("y", "x")];
    expect(addDependencyProblem("z", "x", looped)).toBeNull();
  });

  it("limits the number of blockers per task", () => {
    const many = Array.from({ length: MAX_BLOCKERS }, (_, i) => e(`b${i}`, "t"));
    expect(addDependencyProblem("t", "new", many)).toBe("too-many");
    expect(addDependencyProblem("other", "new", many)).toBeNull();
  });
});

describe("dependencyView", () => {
  it("splits edges into blockedBy / blocks, open blockers first, and flags blocked", () => {
    const tasks = new Map([t("a", "done"), t("b"), t("c"), t("x")].map(x => [x.id, x]));
    const view = dependencyView("x", [e("a", "x"), e("b", "x"), e("x", "c"), e("y", "z")], tasks);
    expect(view.blockedBy.map(x => x.id)).toEqual(["b", "a"]);
    expect(view.blocks.map(x => x.id)).toEqual(["c"]);
    expect(view.blocked).toBe(true);
  });

  it("is not blocked when all blockers are done or archived, and skips unknown tasks", () => {
    const tasks = new Map([t("a", "done"), t("b", "todo", true)].map(x => [x.id, x]));
    const view = dependencyView("x", [e("a", "x"), e("b", "x"), e("gone", "x")], tasks);
    expect(view.blockedBy.map(x => x.id)).toEqual(["a", "b"]);
    expect(view.blocked).toBe(false);
  });
});

describe("blockedTaskIds", () => {
  it("returns tasks with at least one open blocker", () => {
    const blockers = new Map([["a", t("a")], ["d", t("d", "done")], ["r", t("r", "todo", true)]]);
    const ids = blockedTaskIds([e("a", "x"), e("d", "y"), e("r", "z"), e("d", "x")], blockers);
    expect([...ids]).toEqual(["x"]);
  });
});

describe("parseBlockerId", () => {
  it("accepts a trimmed id and rejects everything else", () => {
    expect(parseBlockerId({ blocker: " t1 " })).toEqual({ ok: true, value: "t1" });
    for (const bad of [null, [], "t1", {}, { blocker: "" }, { blocker: "  " }, { blocker: 3 }, { blocker: "x".repeat(101) }]) {
      expect(parseBlockerId(bad).ok).toBe(false);
    }
  });
});

describe("blockerCandidates", () => {
  const tasks = [
    { id: "t1", title: "Login page", status: "todo" },
    { id: "t2", title: "Login API", status: "done" },
    { id: "t3", title: "Logout", status: "todo" },
    { id: "t4", title: "Login tests", status: "review" },
    { id: "t5", title: "Login docs", status: "todo" },
  ];
  const view = { blockedBy: [t("t4")], blocks: [t("t5")] };

  it("matches all words in title or id, skips self, blockers and blocked tasks, open first", () => {
    expect(blockerCandidates("t1", "login", tasks, view).map(x => x.id)).toEqual(["t2"]);
    expect(blockerCandidates("t3", "LOG", tasks, view).map(x => x.id)).toEqual(["t1", "t2"]);
    expect(blockerCandidates("t9", "log", tasks, { blockedBy: [], blocks: [] }).map(x => x.id))
      .toEqual(["t5", "t1", "t4", "t3", "t2"]);
    expect(blockerCandidates("t9", "page t1", tasks, { blockedBy: [], blocks: [] }).map(x => x.id)).toEqual(["t1"]);
  });

  it("returns nothing for an empty query and respects the limit", () => {
    expect(blockerCandidates("t1", "  ", tasks, view)).toEqual([]);
    expect(blockerCandidates("t9", "o", tasks, { blockedBy: [], blocks: [] }, 2)).toHaveLength(2);
  });
});

describe("openBlockersOf / applyDependencyView / blockedMoveWarning", () => {
  const tasks = new Map([t("a"), t("b", "done"), t("x")].map(x => [x.id, x]));

  it("lists only loaded, not-done blockers", () => {
    const edges = [e("a", "x"), e("b", "x"), e("archived", "x"), e("x", "a")];
    expect(openBlockersOf("x", edges, tasks).map(x => x.id)).toEqual(["a"]);
    expect(openBlockersOf("a", edges, tasks).map(x => x.id)).toEqual(["x"]);
    expect(openBlockersOf("b", edges, tasks)).toEqual([]);
  });

  it("replaces all edges of a task with the fresh view", () => {
    const edges = [e("a", "x"), e("x", "b"), e("a", "b")];
    expect(applyDependencyView(edges, "x", { blockedBy: [t("c")], blocks: [t("d")] }))
      .toEqual([e("a", "b"), e("c", "x"), e("x", "d")]);
  });

  it("names up to three blockers in the warning", () => {
    expect(blockedMoveWarning("Ship", [{ title: "A" }])).toBe("“Ship” is still blocked by:\n• A\n\nMove it anyway?");
    const msg = blockedMoveWarning("Ship", ["A", "B", "C", "D", "E"].map(title => ({ title })));
    expect(msg).toContain("• C\n• … and 2 more");
    expect(msg).not.toContain("• D");
  });
});

describe("findCycle", () => {
  it("finds direct and transitive cycles, null for a DAG", () => {
    expect(findCycle([])).toBeNull();
    expect(findCycle([e("a", "b"), e("b", "c"), e("a", "c")])).toBeNull();
    expect(findCycle([e("a", "b"), e("b", "a")])).toEqual(["a", "b", "a"]);
    expect(findCycle([e("x", "a"), e("a", "b"), e("b", "c"), e("c", "a")])).toEqual(["a", "b", "c", "a"]);
  });
});

describe("planSyncDependencies", () => {
  const known = new Set(["a", "b", "c", "d"]);

  it("replaces the blockers of listed tasks only and returns the difference", () => {
    const edges = [e("a", "c"), e("b", "c"), e("a", "d")];
    const plan  = planSyncDependencies(edges, [{ id: "c", blockedBy: ["b", "d", "d"] }], known);
    expect(plan).toEqual({ ok: true, add: [e("d", "c")], remove: [e("a", "c")] });
  });

  it("an empty list removes all blockers; an unchanged list changes nothing", () => {
    const edges = [e("a", "c"), e("b", "c")];
    expect(planSyncDependencies(edges, [{ id: "c", blockedBy: [] }], known))
      .toEqual({ ok: true, add: [], remove: edges });
    expect(planSyncDependencies(edges, [{ id: "c", blockedBy: ["b", "a"] }], known))
      .toEqual({ ok: true, add: [], remove: [] });
  });

  it("rejects self-links, unknown ids and too many blockers", () => {
    const many = Array.from({ length: MAX_BLOCKERS + 1 }, (_, i) => `t${i}`);
    const plan = planSyncDependencies([], [
      { id: "a", blockedBy: ["a", "zz"] },
      { id: "b", blockedBy: many },
    ], new Set([...known, ...many]));
    expect(plan).toEqual({ ok: false, errors: [
      "task a: cannot be blocked by itself",
      'task a: unknown blocker "zz"',
      `task b: at most ${MAX_BLOCKERS} blockers`,
    ] });
  });

  it("rejects cycles in the resulting graph, also across stored edges", () => {
    const plan = planSyncDependencies([e("a", "b"), e("b", "c")], [{ id: "a", blockedBy: ["c"] }], known);
    expect(plan).toEqual({ ok: false, errors: ["blockedBy forms a cycle: a → b → c → a"] });
    // Replacing the edge that closed the loop is fine.
    expect(planSyncDependencies([e("a", "b"), e("b", "c")], [
      { id: "a", blockedBy: ["c"] }, { id: "b", blockedBy: [] },
    ], known)).toEqual({ ok: true, add: [e("c", "a")], remove: [e("a", "b")] });
  });
});

describe("blockersByTask", () => {
  it("groups sorted blocker ids by blocked task", () => {
    expect(blockersByTask([e("b", "x"), e("a", "x"), e("a", "y")]))
      .toEqual(new Map([["x", ["a", "b"]], ["y", ["a"]]]));
  });
});
