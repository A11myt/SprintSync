import { describe, expect, it } from "vitest";
import {
  creationEvent, diffTask, encodeValue, snapshotFromRow, type TaskSnapshot,
} from "../activity";

const base: TaskSnapshot = snapshotFromRow({
  title: "Fix login", status: "todo", priority: "medium",
  epicId: "auth", sprintId: null, assignee: "anna",
  tags: ["bug"], estimate: 3, due: null, body: "Steps", archived: false,
});

describe("snapshotFromRow", () => {
  it("maps DB column names and fills defaults", () => {
    expect(snapshotFromRow({ title: "T", status: "backlog", priority: "low" })).toEqual({
      title: "T", status: "backlog", priority: "low",
      epic: null, sprint: null, assignee: null, tags: [], estimate: null,
      due: null, body: "", archived: false,
    });
    expect(base.epic).toBe("auth");
  });
});

describe("encodeValue", () => {
  it("stores empty values as null and special fields as strings", () => {
    expect(encodeValue("sprint", base)).toBeNull();
    expect(encodeValue("due", { ...base, due: "" })).toBeNull();
    expect(encodeValue("estimate", base)).toBe("3");
    expect(encodeValue("estimate", { ...base, estimate: 0 })).toBe("0");
    expect(encodeValue("tags", base)).toBe('["bug"]');
    expect(encodeValue("tags", { ...base, tags: [] })).toBeNull();
    expect(encodeValue("archived", base)).toBe("false");
    expect(encodeValue("body", base)).toBeNull();
  });
});

describe("diffTask", () => {
  it("returns nothing when nothing changed", () => {
    expect(diffTask("t1", base, { ...base, tags: [...base.tags] }, "jason")).toEqual([]);
  });

  it("emits one event per changed field with old and new value", () => {
    const after = { ...base, status: "done", sprint: "sprint-3", estimate: null };
    expect(diffTask("t1", base, after, "jason")).toEqual([
      { taskId: "t1", actor: "jason", field: "status",   fromValue: "todo", toValue: "done" },
      { taskId: "t1", actor: "jason", field: "sprint",   fromValue: null,   toValue: "sprint-3" },
      { taskId: "t1", actor: "jason", field: "estimate", fromValue: "3",    toValue: null },
    ]);
  });

  it("records body changes without the text", () => {
    expect(diffTask("t1", base, { ...base, body: "New text" }, undefined)).toEqual([
      { taskId: "t1", actor: null, field: "body", fromValue: null, toValue: null },
    ]);
  });

  it("treats tag order as a change but empty vs. unset as equal", () => {
    const two = { ...base, tags: ["a", "b"] };
    expect(diffTask("t1", two, { ...two, tags: ["b", "a"] }, "x")).toHaveLength(1);
    expect(diffTask("t1", { ...base, due: null }, { ...base, due: "" }, "x")).toEqual([]);
  });

  it("logs archiving", () => {
    expect(diffTask("t1", base, { ...base, archived: true }, "admin")).toEqual([
      { taskId: "t1", actor: "admin", field: "archived", fromValue: "false", toValue: "true" },
    ]);
  });
});

describe("creationEvent", () => {
  it("marks the creation without values", () => {
    expect(creationEvent("t1", "anna")).toEqual({
      taskId: "t1", actor: "anna", field: "created", fromValue: null, toValue: null,
    });
  });
});
