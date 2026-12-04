import { describe, expect, it } from "vitest";
import { epicIdBase, nextSprintId, slugify, uniqueEpicId } from "../ids";

describe("slugify", () => {
  it("lowercases and dashes whitespace", () => {
    expect(slugify("Hello  World")).toBe("hello-world");
  });
  it("keeps German umlauts and drops other symbols", () => {
    expect(slugify("Größe & Übersicht!")).toBe("größe-übersicht");
  });
  it("truncates to 50 characters", () => {
    expect(slugify("a".repeat(80))).toHaveLength(50);
  });
});

describe("nextSprintId", () => {
  it("starts at sprint-01", () => {
    expect(nextSprintId([])).toBe("sprint-01");
  });
  it("uses the highest number, not the count", () => {
    expect(nextSprintId(["sprint-01", "sprint-05"])).toBe("sprint-06");
  });
  it("ignores IDs outside the sprint-NN scheme", () => {
    expect(nextSprintId(["q3-planning", "sprint-02", "sprint-x"])).toBe("sprint-03");
  });
  it("goes past two digits", () => {
    expect(nextSprintId(["sprint-99"])).toBe("sprint-100");
  });
});

describe("uniqueEpicId", () => {
  it("returns the slug when free", () => {
    expect(uniqueEpicId("Payments", [])).toBe("payments");
  });
  it("appends a counter when taken", () => {
    expect(uniqueEpicId("Payments", ["payments", "payments-2"])).toBe("payments-3");
  });
  it("falls back to 'epic' for titles without slug characters", () => {
    expect(epicIdBase("🚀🚀")).toBe("epic");
    expect(uniqueEpicId("🚀", ["epic"])).toBe("epic-2");
  });
  it("trims leading and trailing dashes", () => {
    expect(uniqueEpicId("  !Launch! ", [])).toBe("launch");
  });
});
