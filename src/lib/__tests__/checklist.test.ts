import { describe, it, expect } from "vitest";
import {
  applyChecklistOp, bodyWithoutChecklist, checklistProgress, parseChecklist, parseChecklistOp,
} from "../checklist";

const BODY = [
  "Intro text",
  "- [ ] write tests",
  "- [x] design",
  "  * [X] nested done",
  "1. [ ] ordered",
  "- [-] cancelled (not an item)",
  "- not a task",
  "```",
  "- [ ] inside code",
  "```",
  "+ [ ]",
].join("\n");

describe("parseChecklist", () => {
  it("finds task-list lines with all bullet styles, skips code fences and other markers", () => {
    expect(parseChecklist(BODY)).toEqual([
      { index: 0, line: 1,  checked: false, text: "write tests" },
      { index: 1, line: 2,  checked: true,  text: "design" },
      { index: 2, line: 3,  checked: true,  text: "nested done" },
      { index: 3, line: 4,  checked: false, text: "ordered" },
      { index: 4, line: 10, checked: false, text: "" },
    ]);
  });

  it("handles empty bodies and CRLF", () => {
    expect(parseChecklist("")).toEqual([]);
    expect(parseChecklist("- [x] a\r\n- [ ] b")).toHaveLength(2);
  });

  it("only closes a fence with the same marker", () => {
    expect(parseChecklist("~~~\n```\n- [ ] hidden\n~~~\n- [ ] shown")).toEqual([
      { index: 0, line: 4, checked: false, text: "shown" },
    ]);
  });
});

describe("checklistProgress / bodyWithoutChecklist", () => {
  it("counts done and total", () => {
    expect(checklistProgress(BODY)).toEqual({ done: 2, total: 5 });
    expect(checklistProgress("no list")).toBeNull();
  });

  it("strips checklist lines for previews", () => {
    expect(bodyWithoutChecklist("Intro\n- [ ] a\n- [x] b")).toBe("Intro");
    expect(bodyWithoutChecklist("plain")).toBe("plain");
  });
});

describe("applyChecklistOp", () => {
  it("toggles the addressed item and keeps the rest of the line", () => {
    const res = applyChecklistOp(BODY, { op: "toggle", index: 0, text: "write tests", checked: true });
    expect(res).toMatchObject({ ok: true, change: { field: "checklist.check", from: null, to: "write tests" } });
    if (res.ok) expect(res.body.split("\n")[1]).toBe("- [x] write tests");

    const un = applyChecklistOp(BODY, { op: "toggle", index: 2, text: "nested done", checked: false });
    if (un.ok) expect(un.body.split("\n")[3]).toBe("  * [ ] nested done");
    expect(un).toMatchObject({ ok: true, change: { field: "checklist.uncheck" } });
  });

  it("is a no-op when the item already has the wanted state", () => {
    expect(applyChecklistOp(BODY, { op: "toggle", index: 1, text: "design", checked: true }))
      .toEqual({ ok: true, body: BODY, change: null });
  });

  it("reports a conflict when the item at index is a different one", () => {
    expect(applyChecklistOp(BODY, { op: "toggle", index: 0, text: "design", checked: true }))
      .toEqual({ ok: false, reason: "conflict" });
    expect(applyChecklistOp(BODY, { op: "remove", index: 9, text: "x" }))
      .toEqual({ ok: false, reason: "conflict" });
  });

  it("keeps CRLF line endings", () => {
    const res = applyChecklistOp("a\r\n- [ ] b\r\nc", { op: "toggle", index: 0, text: "b", checked: true });
    expect(res).toMatchObject({ ok: true, body: "a\r\n- [x] b\r\nc" });
  });

  it("adds below the last item with its bullet style", () => {
    const res = applyChecklistOp("- [ ] a\n  * [x] b\n\nOutro", { op: "add", text: "c" });
    expect(res).toMatchObject({ ok: true, body: "- [ ] a\n  * [x] b\n  * [ ] c\n\nOutro", change: { field: "checklist.add", to: "c" } });
  });

  it("continues ordered lists", () => {
    expect(applyChecklistOp("1. [ ] a\n2. [ ] b", { op: "add", text: "c" }))
      .toMatchObject({ ok: true, body: "1. [ ] a\n2. [ ] b\n3. [ ] c" });
  });

  it("appends a new list after existing text, or starts one in an empty body", () => {
    expect(applyChecklistOp("Intro\n\n", { op: "add", text: "a" })).toMatchObject({ ok: true, body: "Intro\n\n- [ ] a" });
    expect(applyChecklistOp("", { op: "add", text: "a" })).toMatchObject({ ok: true, body: "- [ ] a" });
  });

  it("removes and renames items", () => {
    expect(applyChecklistOp("- [ ] a\n- [x] b", { op: "remove", index: 1, text: "b" }))
      .toEqual({ ok: true, body: "- [ ] a", change: { field: "checklist.remove", from: "b", to: null } });
    expect(applyChecklistOp("- [x] a", { op: "rename", index: 0, text: "a", newText: "A!" }))
      .toEqual({ ok: true, body: "- [x] A!", change: { field: "checklist.rename", from: "a", to: "A!" } });
    expect(applyChecklistOp("- [x] a", { op: "rename", index: 0, text: "a", newText: "a" }))
      .toEqual({ ok: true, body: "- [x] a", change: null });
  });
});

describe("parseChecklistOp", () => {
  it("accepts valid ops and normalises item text to one line", () => {
    expect(parseChecklistOp({ op: "add", text: "  two\nlines " })).toEqual({ ok: true, value: { op: "add", text: "two lines" } });
    expect(parseChecklistOp({ op: "toggle", index: 0, text: "a", checked: true }))
      .toEqual({ ok: true, value: { op: "toggle", index: 0, text: "a", checked: true } });
    expect(parseChecklistOp({ op: "remove", index: 1, text: "" }))
      .toEqual({ ok: true, value: { op: "remove", index: 1, text: "" } });
    expect(parseChecklistOp({ op: "rename", index: 1, text: "a", newText: "b" }))
      .toEqual({ ok: true, value: { op: "rename", index: 1, text: "a", newText: "b" } });
  });

  it("rejects invalid input", () => {
    expect(parseChecklistOp(null).ok).toBe(false);
    expect(parseChecklistOp({ op: "nope" }).ok).toBe(false);
    expect(parseChecklistOp({ op: "add", text: "  " }).ok).toBe(false);
    expect(parseChecklistOp({ op: "add", text: "x".repeat(501) }).ok).toBe(false);
    expect(parseChecklistOp({ op: "toggle", index: -1, text: "a", checked: true }).ok).toBe(false);
    expect(parseChecklistOp({ op: "toggle", index: 0, text: "a" }).ok).toBe(false);
    expect(parseChecklistOp({ op: "rename", index: 0, text: "a", newText: "" }).ok).toBe(false);
  });
});
