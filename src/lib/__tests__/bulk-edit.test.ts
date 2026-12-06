import { describe, it, expect } from "vitest";
import { parseBulkEdit, bulkEditChanges, applyBulkEdit, editTagList } from "../bulk-edit";
import { MAX_BULK_TASKS } from "../bulk-plan";
import { MAX_TAGS } from "../validation";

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
    ["addTags string",   { ids: ["a"], set: { addTags: "ui" } }],
    ["addTags empty",    { ids: ["a"], set: { addTags: [] } }],
    ["addTags blank",    { ids: ["a"], set: { addTags: ["  "] } }],
    ["removeTags null",  { ids: ["a"], set: { removeTags: null } }],
    ["removeTags nums",  { ids: ["a"], set: { removeTags: [1] } }],
    ["add + remove same", { ids: ["a"], set: { addTags: ["UI"], removeTags: ["ui"] } }],
    ["too many tags",    { ids: ["a"], set: { addTags: Array.from({ length: MAX_TAGS + 1 }, (_, i) => `t${i}`) } }],
  ])("rejects %s", (_name, body) => {
    expect(parseBulkEdit(body).ok).toBe(false);
  });

  it("accepts addTags/removeTags: trimmed, case-insensitively unique", () => {
    expect(parseBulkEdit({ ids: ["a"], set: { addTags: [" ui ", "UI", "bug"], removeTags: ["old"] } }))
      .toEqual({ ok: true, value: { ids: ["a"], set: { addTags: ["ui", "bug"], removeTags: ["old"] } } });
  });

  it("tags can be combined with the other fields", () => {
    const r = parseBulkEdit({ ids: ["a"], set: { priority: "high", addTags: ["ui"] } });
    expect(r.ok && r.value.set).toEqual({ priority: "high", addTags: ["ui"] });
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

describe("editTagList", () => {
  it("removes case-insensitively and keeps the order of the rest", () => {
    expect(editTagList(["UI", "bug", "backend"], [], ["ui"])).toEqual(["bug", "backend"]);
  });

  it("appends new tags but not ones the task already has in another spelling", () => {
    expect(editTagList(["UI"], ["ui", "bug"])).toEqual(["UI", "bug"]);
  });

  it("works on tasks without tags and does not mutate the input", () => {
    const tags = ["a"];
    expect(editTagList(undefined, ["x"])).toEqual(["x"]);
    expect(editTagList(tags, ["b"], ["a"])).toEqual(["b"]);
    expect(tags).toEqual(["a"]);
  });
});

describe("bulkEditChanges – tags", () => {
  const task = { priority: "medium" as const, assignee: undefined, epic: undefined, tags: ["ui", "bug"] };

  it("returns the full new tag list when it changes", () => {
    expect(bulkEditChanges(task, { addTags: ["backend"] })).toEqual({ tags: ["ui", "bug", "backend"] });
    expect(bulkEditChanges(task, { removeTags: ["BUG"] })).toEqual({ tags: ["ui"] });
  });

  it("no change when the tag is already there / not there", () => {
    expect(bulkEditChanges(task, { addTags: ["UI"] })).toEqual({});
    expect(bulkEditChanges(task, { removeTags: ["nope"] })).toEqual({});
  });
});

describe("applyBulkEdit", () => {
  it("adds and removes tags optimistically", () => {
    const t = { id: "t1", priority: "low" as const, tags: ["ui"] };
    expect(applyBulkEdit(t, { addTags: ["bug"], removeTags: ["ui"] }).tags).toEqual(["bug"]);
    expect(applyBulkEdit(t, { priority: "high" }).tags).toBe(t.tags); // untouched when no tag op
  });

  it("sets fields and removes cleared ones, leaves the rest", () => {
    const t = { id: "t1", priority: "low" as const, assignee: "bob", epic: "E1" };
    expect(applyBulkEdit(t, { priority: "urgent", epic: null }))
      .toEqual({ id: "t1", priority: "urgent", assignee: "bob", epic: undefined });
    expect(t.priority).toBe("low"); // not mutated
  });
});
