import { describe, expect, it } from "vitest";
import {
  findUnknownSyncRefs,
  isIsoDate,
  parseEpicCreate,
  parseEpicPatch,
  parseSprintCreate,
  parseSprintPatch,
  parseSyncPayload,
  parseTaskCreate,
  parseTaskPatch,
  parseBoardSettingsPatch,
  storedBoardSettings,
} from "../validation";

function errorsOf(r: { ok: boolean; errors?: string[] }) {
  return r.ok ? [] : r.errors!;
}

describe("isIsoDate", () => {
  it("accepts real YYYY-MM-DD dates", () => {
    expect(isIsoDate("2026-12-04")).toBe(true);
    expect(isIsoDate("2024-02-29")).toBe(true);
  });
  it("rejects impossible dates and other formats", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("04.12.2026")).toBe(false);
    expect(isIsoDate("2026-12-04T10:00:00Z")).toBe(false);
    expect(isIsoDate(20261204)).toBe(false);
  });
});

describe("parseTaskCreate", () => {
  it("applies defaults for a minimal payload (as sent by the board forms)", () => {
    const r = parseTaskCreate({ title: "  Write tests ", tags: [] });
    expect(r).toEqual({
      ok: true,
      value: {
        title: "Write tests", status: "backlog", priority: "medium",
        epic: undefined, sprint: undefined, assignee: undefined,
        estimate: undefined, due: undefined, tags: [], body: "",
      },
    });
  });

  it("accepts a full valid payload", () => {
    const r = parseTaskCreate({
      title: "X", status: "in-progress", priority: "urgent", epic: "e1", sprint: "sprint-01",
      assignee: "jason", estimate: 5, due: "2026-12-24", tags: ["a", "a", " b "], body: "md",
    });
    expect(r.ok && r.value).toMatchObject({ status: "in-progress", estimate: 5, tags: ["a", "b"] });
  });

  it("treats null and empty strings as unset", () => {
    const r = parseTaskCreate({ title: "X", epic: null, assignee: "", due: null, estimate: null });
    expect(r.ok && r.value).toMatchObject({ epic: undefined, assignee: undefined, due: undefined, estimate: undefined });
  });

  it("collects all errors", () => {
    const errors = errorsOf(parseTaskCreate({
      title: " ", status: "doing", priority: "p1", estimate: 2.5, due: "tomorrow", tags: "a,b", body: 3,
    }));
    expect(errors).toHaveLength(7);
    expect(errors.join("\n")).toMatch(/title is required/);
    expect(errors.join("\n")).toMatch(/status must be one of: backlog, todo, in-progress, review, done/);
  });

  it("rejects negative and huge estimates", () => {
    expect(parseTaskCreate({ title: "X", estimate: -1 }).ok).toBe(false);
    expect(parseTaskCreate({ title: "X", estimate: 100000 }).ok).toBe(false);
    expect(parseTaskCreate({ title: "X", estimate: 0 }).ok).toBe(true);
  });

  it("rejects non-object bodies", () => {
    expect(parseTaskCreate(null).ok).toBe(false);
    expect(parseTaskCreate([]).ok).toBe(false);
    expect(parseTaskCreate("x").ok).toBe(false);
  });
});

describe("parseTaskPatch", () => {
  it("only contains keys that were sent", () => {
    expect(parseTaskPatch({ status: "done" })).toEqual({ ok: true, value: { status: "done" } });
  });

  it("keeps null for clearable fields so the server clears them", () => {
    const r = parseTaskPatch({ epic: null, sprint: null, assignee: null, due: null, estimate: null });
    expect(r).toEqual({ ok: true, value: { epic: null, sprint: null, assignee: null, due: null, estimate: null } });
  });

  it("accepts the full payload sent by the task detail modal", () => {
    const r = parseTaskPatch({
      title: "T", status: "review", priority: "low", body: "", epic: null,
      sprint: "sprint-02", assignee: null, due: "2026-12-31", estimate: 3,
    });
    expect(r.ok).toBe(true);
  });

  it("rejects null for non-clearable fields and invalid values", () => {
    expect(errorsOf(parseTaskPatch({ title: null }))).toEqual(["title is required"]);
    expect(parseTaskPatch({ status: null }).ok).toBe(false);
    expect(parseTaskPatch({ tags: null }).ok).toBe(false);
    expect(parseTaskPatch({ priority: "critical" }).ok).toBe(false);
    expect(parseTaskPatch({ due: "2026-13-01" }).ok).toBe(false);
  });
});

describe("parseSprintCreate / parseSprintPatch", () => {
  it("defaults and accepts empty dates", () => {
    const r = parseSprintCreate({ title: "S1", goal: null, startDate: "", endDate: "" });
    expect(r).toEqual({ ok: true, value: { title: "S1", goal: "", startDate: "", endDate: "", status: "planned" } });
  });

  it("rejects end before start and unknown status", () => {
    expect(errorsOf(parseSprintCreate({ title: "S", startDate: "2026-12-10", endDate: "2026-12-01" })))
      .toEqual(["endDate must not be before startDate"]);
    expect(parseSprintCreate({ title: "S", status: "running" }).ok).toBe(false);
  });

  it("parses the close action from the sprints view", () => {
    expect(parseSprintPatch({ status: "closed", moveOpenToBacklog: true }))
      .toEqual({ ok: true, value: { status: "closed", moveOpenToBacklog: true } });
  });

  it("defaults moveOpenToBacklog to false and validates its type", () => {
    expect(parseSprintPatch({ status: "active" })).toEqual({ ok: true, value: { status: "active", moveOpenToBacklog: false } });
    expect(parseSprintPatch({ moveOpenToBacklog: "yes" }).ok).toBe(false);
  });
});

describe("parseEpicCreate / parseEpicPatch", () => {
  it("defaults color and status", () => {
    expect(parseEpicCreate({ title: "E" })).toEqual({
      ok: true, value: { title: "E", description: "", color: "#5a8fd4", status: "active" },
    });
  });

  it("validates color and status", () => {
    expect(parseEpicCreate({ title: "E", color: "red" }).ok).toBe(false);
    expect(parseEpicCreate({ title: "E", color: "#abc" }).ok).toBe(true);
    expect(parseEpicPatch({ status: "archived" }).ok).toBe(false);
    expect(parseEpicPatch({ status: "done" })).toEqual({ ok: true, value: { status: "done" } });
  });
});

describe("parseSyncPayload", () => {
  it("accepts an empty payload", () => {
    expect(parseSyncPayload({})).toEqual({ ok: true, value: { epics: [], sprints: [], tasks: [], skipped: 0 } });
  });

  it("normalises full objects with defaults (missing optional fields = empty)", () => {
    const r = parseSyncPayload({
      epics:   [{ id: "e1", title: "Epic" }],
      sprints: [{ id: "sprint-01", title: "S1", startDate: "2026-12-01" }],
      tasks:   [{ id: "t1", title: "Task", epic: "e1", due: "" }],
    });
    expect(r.ok && r.value).toEqual({
      epics:   [{ id: "e1", title: "Epic", description: "", color: "#888", status: "active" }],
      sprints: [{ id: "sprint-01", title: "S1", goal: "", startDate: "2026-12-01", endDate: "", status: "planned" }],
      tasks:   [{
        id: "t1", title: "Task", status: "backlog", priority: "medium", epic: "e1", sprint: null,
        assignee: null, tags: [], estimate: null, due: null, body: "",
      }],
      skipped: 0,
    });
  });

  it("blockedBy: missing → kept as is, null → cleared, list → trimmed ids, else 400", () => {
    const r = parseSyncPayload({ tasks: [
      { id: "a", title: "A" },
      { id: "b", title: "B", blockedBy: null },
      { id: "c", title: "C", blockedBy: [" a ", "b"] },
    ] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect("blockedBy" in r.value.tasks[0]).toBe(false);
    expect(r.value.tasks[1].blockedBy).toEqual([]);
    expect(r.value.tasks[2].blockedBy).toEqual(["a", "b"]);
    for (const bad of ["a", [""], [1], ["x".repeat(101)]]) {
      const res = parseSyncPayload({ tasks: [{ id: "t", title: "T", blockedBy: bad }] });
      expect(res).toEqual({ ok: false, errors: ["tasks[0].blockedBy must be a list of task ids"] });
    }
  });

  it("skips entries without id or title, like before", () => {
    const r = parseSyncPayload({ tasks: [{ title: "no id" }, { id: "x" }, "garbage"] });
    expect(r.ok && r.value.skipped).toBe(3);
  });

  it("rejects the whole payload on invalid values and names the entry", () => {
    const r = parseSyncPayload({
      tasks: [{ id: "ok", title: "fine" }, { id: "t2", title: "bad", status: "wip", estimate: "3" }],
    });
    expect(errorsOf(r)).toEqual([
      "tasks[1].status must be one of: backlog, todo, in-progress, review, done",
      "tasks[1].estimate must be a whole number between 0 and 1000",
    ]);
  });

  it("rejects non-array collections", () => {
    expect(errorsOf(parseSyncPayload({ tasks: {} }))).toEqual(["tasks must be an array"]);
  });
});

describe("findUnknownSyncRefs", () => {
  it("reports epics and sprints that do not exist", () => {
    const errors = findUnknownSyncRefs(
      [
        { id: "t1", epic: "e1", sprint: "sprint-01" },
        { id: "t2", epic: "nope", sprint: null },
        { id: "t3", epic: null, sprint: "sprint-99" },
      ],
      ["e1"],
      new Set(["sprint-01"]),
    );
    expect(errors).toEqual([
      'task t2: unknown epic "nope"',
      'task t3: unknown sprint "sprint-99"',
    ]);
  });
});

describe("board settings", () => {
  it("accepts known boolean toggles", () => {
    expect(parseBoardSettingsPatch({ showComments: false })).toEqual({ ok: true, value: { showComments: false } });
    expect(parseBoardSettingsPatch({ showStoryPoints: true, showComments: undefined }))
      .toEqual({ ok: true, value: { showStoryPoints: true } });
  });
  it("rejects unknown keys, non-booleans, empty patches and non-objects", () => {
    expect(errorsOf(parseBoardSettingsPatch({ theme: "dark" }))).toEqual(["unknown setting: theme"]);
    expect(errorsOf(parseBoardSettingsPatch({ showComments: "no" }))).toEqual(["showComments must be true or false"]);
    expect(errorsOf(parseBoardSettingsPatch({ showComments: null }))).toHaveLength(1);
    expect(errorsOf(parseBoardSettingsPatch({}))).toEqual(["nothing to update"]);
    expect(errorsOf(parseBoardSettingsPatch([true]))).toHaveLength(1);
  });
  it("keeps only valid stored values", () => {
    expect(storedBoardSettings({ showComments: false, showStoryPoints: "yes", extra: 1 })).toEqual({ showComments: false });
    expect(storedBoardSettings(null)).toEqual({});
    expect(storedBoardSettings("x")).toEqual({});
  });
});
