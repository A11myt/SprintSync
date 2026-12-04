import { describe, expect, it } from "vitest";
import { collectTags, formatTagInput, matchesTag, normalizeTag, parseTagInput } from "../tags";

describe("normalizeTag", () => {
  it("trims and lowercases", () => {
    expect(normalizeTag("  Frontend ")).toBe("frontend");
  });
});

describe("collectTags", () => {
  it("returns distinct tags sorted, case-insensitively deduplicated", () => {
    const tasks = [
      { tags: ["ui", "Backend"] },
      { tags: ["UI", "api"] },
      { tags: [] },
      { tags: null },
      {},
    ];
    expect(collectTags(tasks)).toEqual(["api", "Backend", "ui"]);
  });

  it("drops empty and whitespace-only tags", () => {
    expect(collectTags([{ tags: ["", "  ", " bug "] }])).toEqual(["bug"]);
  });
});

describe("matchesTag", () => {
  it("matches everything when no tag is selected", () => {
    expect(matchesTag({ tags: [] }, "")).toBe(true);
    expect(matchesTag({ tags: null }, "")).toBe(true);
  });

  it("matches case-insensitively", () => {
    expect(matchesTag({ tags: ["Bug"] }, "bug")).toBe(true);
    expect(matchesTag({ tags: ["bug"] }, " BUG ")).toBe(true);
  });

  it("rejects tasks without the tag", () => {
    expect(matchesTag({ tags: ["feature"] }, "bug")).toBe(false);
    expect(matchesTag({}, "bug")).toBe(false);
  });
});

describe("parseTagInput", () => {
  it("splits on commas and whitespace and strips #", () => {
    expect(parseTagInput("ui, #bug  backend,,")).toEqual(["ui", "bug", "backend"]);
  });

  it("returns [] for empty input (clears tags)", () => {
    expect(parseTagInput("")).toEqual([]);
    expect(parseTagInput(" , # ")).toEqual([]);
  });

  it("removes case-insensitive duplicates, first spelling wins", () => {
    expect(parseTagInput("Bug bug #BUG")).toEqual(["Bug"]);
  });

  it("round-trips with formatTagInput", () => {
    const tags = ["ui", "Backend"];
    expect(parseTagInput(formatTagInput(tags))).toEqual(tags);
    expect(formatTagInput(null)).toBe("");
  });
});
