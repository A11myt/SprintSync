import { describe, expect, it } from "vitest";
import {
  creationEvent, describeEvent, diffTask, encodeValue, groupActivity, snapshotFromRow, type TaskSnapshot,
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

describe("describeEvent", () => {
  const ev = (field: string, fromValue: string | null, toValue: string | null) => ({ field, fromValue, toValue });
  const names = { sprints: { "sprint-3": "Sprint 3" }, epics: { auth: "Auth" } };

  it("describes status, assignment and sprint moves", () => {
    expect(describeEvent(ev("status", "todo", "done"))).toBe("moved from todo to done");
    expect(describeEvent(ev("assignee", null, "anna"))).toBe("assigned to @anna");
    expect(describeEvent(ev("assignee", "anna", "ben"))).toBe("reassigned from @anna to @ben");
    expect(describeEvent(ev("assignee", "anna", null))).toBe("unassigned @anna");
    expect(describeEvent(ev("sprint", null, "sprint-3"), names)).toBe("added to sprint Sprint 3");
    expect(describeEvent(ev("sprint", "sprint-3", null), names)).toBe("removed from sprint Sprint 3");
    expect(describeEvent(ev("sprint", "sprint-2", "sprint-3"), names)).toBe("moved from sprint sprint-2 to Sprint 3");
    expect(describeEvent(ev("epic", null, "auth"), names)).toBe("set epic to Auth");
  });

  it("describes the remaining fields", () => {
    expect(describeEvent(ev("created", null, null))).toBe("created the task");
    expect(describeEvent(ev("body", null, null))).toBe("updated the description");
    expect(describeEvent(ev("archived", "false", "true"))).toBe("archived the task");
    expect(describeEvent(ev("archived", "true", "false"))).toBe("restored the task");
    expect(describeEvent(ev("estimate", null, "5"))).toBe("estimated 5 pts");
    expect(describeEvent(ev("estimate", "3", "5"))).toBe("changed estimate from 3 to 5 pts");
    expect(describeEvent(ev("estimate", "3", null))).toBe("removed the estimate");
    expect(describeEvent(ev("due", null, "2026-12-24"))).toBe("set due date to 2026-12-24");
    expect(describeEvent(ev("tags", null, '["ui","bug"]'))).toBe("set tags to #ui #bug");
    expect(describeEvent(ev("tags", '["ui"]', null))).toBe("removed all tags");
    expect(describeEvent(ev("title", "a", "b"))).toBe("renamed to “b”");
    expect(describeEvent(ev("priority", "low", "high"))).toBe("changed priority from low to high");
    expect(describeEvent(ev("mystery", null, null))).toBe("changed mystery");
  });
});

describe("groupActivity", () => {
  const e = (id: string, actor: string | null, created: string, field = "status") =>
    ({ id, taskId: "t1", actor, field, fromValue: "todo", toValue: "done", created });

  it("groups one save into one entry and lists newest first", () => {
    const entries = groupActivity([
      e("3", "ben",  "2026-12-04T10:05:00Z"),
      e("1", "anna", "2026-12-04T10:00:00Z", "created"),
      e("2", "anna", "2026-12-04T10:00:30Z"),
    ]);
    expect(entries).toEqual([
      { key: "3", actor: "ben",  created: "2026-12-04T10:05:00Z", lines: ["moved from todo to done"] },
      { key: "1", actor: "anna", created: "2026-12-04T10:00:00Z", lines: ["created the task", "moved from todo to done"] },
    ]);
  });

  it("splits when the gap is longer than the window or the actor differs", () => {
    expect(groupActivity([
      e("1", "anna", "2026-12-04T10:00:00Z"),
      e("2", "anna", "2026-12-04T10:02:00Z"),
      e("3", null,   "2026-12-04T10:02:10Z"),
    ])).toHaveLength(3);
    expect(groupActivity([])).toEqual([]);
  });
});

describe("describeEvent – checklist", () => {
  const ev = (field: string, fromValue: string | null, toValue: string | null) => ({ field, fromValue, toValue });
  it("describes checklist edits with the item text", () => {
    expect(describeEvent(ev("checklist.check", null, "tests"))).toBe("checked “tests”");
    expect(describeEvent(ev("checklist.uncheck", null, "tests"))).toBe("unchecked “tests”");
    expect(describeEvent(ev("checklist.add", null, "a"))).toBe("added checklist item “a”");
    expect(describeEvent(ev("checklist.remove", "a", null))).toBe("removed checklist item “a”");
    expect(describeEvent(ev("checklist.rename", "a", "b"))).toBe("renamed checklist item “a” to “b”");
    expect(describeEvent(ev("dependency.add", null, "Setup DB"))).toBe("marked as blocked by “Setup DB”");
    expect(describeEvent(ev("dependency.remove", "Setup DB", null))).toBe("removed blocker “Setup DB”");
  });
});
