import { describe, it, expect } from "vitest";
import { parseBulkEdit, bulkEditChanges, applyBulkEdit } from "../bulk-edit";
import { MAX_BULK_TASKS } from "../bulk-plan";

describe("parseBulkEdit", () => {
  it("accepts priority/assignee/epic, trims and de-duplicates ids", () => {
    expect(parseBulkEdit({ ids: [" a ", "b", "a"], set: { priority: "high", assignee: " cleo ", epic: "E1" } }))
      .toEqual({ ok: true, value: { ids: ["a", "b"], set: { priority: "high", assignee: "cleo", epic: "E1" } } });
  });

  it("null or empty string clears assignee/epic", () => {
    expect(parseBulkEdit({ ids: ["a"], set: { assignee: null, epic: "" } }))
      .toEqual({ ok: true, value: { ids: ["a"], set: { assignee: null, epic: null } } });
  });

  it("only includes the fields that were sent", () => {
    const r = parseBulkEdit({ ids: ["a"], set: { priority: "low" } });
    expect(r.ok && Object.keys(r.value.set)).toEqual(["priority"]);
  });

  it.each([
    ["not an object",    "x"],
    ["null body",        null],
    ["ids missing",      { set: { priority: "low" } }],
    ["empty ids",        { ids: [], set: { priority: "low" } }],
    ["blank id",         { ids: [" "], set: { priority: "low" } }],
    ["set missing",      { ids: ["a"] }],
    ["set is array",     { ids: ["a"], set: [] }],
    ["set empty",        { ids: ["a"], set: {} }],
    ["unknown field",    { ids: ["a"], set: { sprint: "S1" } }],
    ["typo next to ok",  { ids: ["a"], set: { priority: "low", asignee: "x" } }],
    ["bad priority",     { ids: ["a"], set: { priority: "asap" } }],
    ["clear priority",   { ids: ["a"], set: { priority: null } }],
    ["assignee number",  { ids: ["a"], set: { assignee: 3 } }],
  ])("rejects %s", (_name, body) => {
    expect(parseBulkEdit(body).ok).toBe(false);
  });

  it("names unknown fields in the error", () => {
    const r = parseBulkEdit({ ids: ["a"], set: { status: "done" } });
    expect(!r.ok && r.errors.join(" ")).toMatch(/status/);
  });

  it("limits the number of tasks per request", () => {
    const many = Array.from({ length: MAX_BULK_TASKS + 1 }, (_, i) => `t${i}`);
    expect(parseBulkEdit({ ids: many, set: { priority: "low" } }).ok).toBe(false);
  });
});

describe("bulkEditChanges", () => {
  const task = { priority: "medium" as const, assignee: "bob", epic: undefined };

  it("returns only fields that differ", () => {
    expect(bulkEditChanges(task, { priority: "medium", assignee: "cleo", epic: "E1" }))
      .toEqual({ assignee: "cleo", epic: "E1" });
  });

  it("treats null and a missing value as the same (no-op clear)", () => {
    expect(bulkEditChanges(task, { epic: null })).toEqual({});
    expect(bulkEditChanges(task, { assignee: null })).toEqual({ assignee: null });
  });

  it("empty patch → nothing", () => {
    expect(bulkEditChanges(task, {})).toEqual({});
  });
});

describe("applyBulkEdit", () => {
  it("sets fields and removes cleared ones, leaves the rest", () => {
    const t = { id: "t1", priority: "low" as const, assignee: "bob", epic: "E1" };
    expect(applyBulkEdit(t, { priority: "urgent", epic: null }))
      .toEqual({ id: "t1", priority: "urgent", assignee: "bob", epic: undefined });
    expect(t.priority).toBe("low"); // not mutated
  });
});
