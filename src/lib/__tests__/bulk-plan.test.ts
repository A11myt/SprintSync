import { describe, it, expect } from "vitest";
import {
  parseBulkPlan, parseBulkArchive, bulkPlanBlocker, toggleSelected, pruneSelected, selectionState, MAX_BULK_TASKS,
} from "../bulk-plan";

describe("parseBulkArchive", () => {
  it("accepts trimmed, de-duplicated ids", () => {
    expect(parseBulkArchive({ ids: [" a ", "a", "b"] })).toEqual({ ok: true, value: { ids: ["a", "b"] } });
  });

  it.each([
    ["not an object", []],
    ["null",          null],
    ["ids missing",   {}],
    ["empty ids",     { ids: [] }],
    ["blank id",      { ids: [""] }],
    ["too many",      { ids: Array.from({ length: MAX_BULK_TASKS + 1 }, (_, i) => `t${i}`) }],
  ])("rejects %s", (_name, body) => {
    expect(parseBulkArchive(body).ok).toBe(false);
  });
});

describe("parseBulkPlan", () => {
  it("accepts ids and a sprint, trims and de-duplicates ids", () => {
    expect(parseBulkPlan({ ids: [" a ", "b", "a"], sprint: " S1 " }))
      .toEqual({ ok: true, value: { ids: ["a", "b"], sprint: "S1" } });
  });

  it("null or empty sprint means: remove from sprint", () => {
    expect(parseBulkPlan({ ids: ["a"], sprint: null })).toEqual({ ok: true, value: { ids: ["a"], sprint: null } });
    expect(parseBulkPlan({ ids: ["a"], sprint: "" })).toEqual({ ok: true, value: { ids: ["a"], sprint: null } });
  });

  it("requires the sprint key so a forgotten field never clears sprints", () => {
    const r = parseBulkPlan({ ids: ["a"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/sprint is required/);
  });

  it.each([
    ["not an object", "x"],
    ["array body",    []],
    ["null body",     null],
    ["ids missing",   { sprint: "S1" }],
    ["ids not array", { ids: "a", sprint: "S1" }],
    ["empty id",      { ids: ["a", "  "], sprint: "S1" }],
    ["non-string id", { ids: [1], sprint: "S1" }],
    ["empty ids",     { ids: [], sprint: "S1" }],
    ["sprint number", { ids: ["a"], sprint: 3 }],
    ["sprint blank",  { ids: ["a"], sprint: "   " }],
  ])("rejects %s", (_name, body) => {
    expect(parseBulkPlan(body).ok).toBe(false);
  });

  it("limits the number of tasks per request (after de-duplication)", () => {
    const many = Array.from({ length: MAX_BULK_TASKS + 1 }, (_, i) => `t${i}`);
    expect(parseBulkPlan({ ids: many, sprint: "S1" }).ok).toBe(false);
    expect(parseBulkPlan({ ids: [...many.slice(0, MAX_BULK_TASKS), "t0"], sprint: "S1" }).ok).toBe(true);
  });
});

describe("bulkPlanBlocker", () => {
  it("only closed sprints are blocked", () => {
    expect(bulkPlanBlocker("planned")).toBeNull();
    expect(bulkPlanBlocker("active")).toBeNull();
    expect(bulkPlanBlocker("closed")).toMatch(/closed/);
  });
});

describe("selection helpers", () => {
  it("toggleSelected adds and removes without mutating", () => {
    const a = new Set(["x"]);
    const b = toggleSelected(a, "y");
    expect([...b]).toEqual(["x", "y"]);
    expect([...toggleSelected(b, "x")]).toEqual(["y"]);
    expect([...a]).toEqual(["x"]);
  });

  it("pruneSelected drops hidden ids and keeps identity when nothing changes", () => {
    const sel = new Set(["a", "b"]);
    expect(pruneSelected(sel, ["a", "b", "c"])).toBe(sel);
    expect([...pruneSelected(sel, ["b", "c"])]).toEqual(["b"]);
    expect(pruneSelected(sel, []).size).toBe(0);
  });

  it("selectionState reflects the visible rows only", () => {
    expect(selectionState(new Set(), ["a"])).toBe("none");
    expect(selectionState(new Set(["a"]), [])).toBe("none");
    expect(selectionState(new Set(["a"]), ["a", "b"])).toBe("some");
    expect(selectionState(new Set(["a", "b", "z"]), ["a", "b"])).toBe("all");
  });
});
