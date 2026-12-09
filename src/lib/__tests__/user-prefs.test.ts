import { describe, expect, it } from "vitest";
import {
  isAppEntry, parseStartPage, parseTheme, startPath, storedStartPage, storedTheme,
} from "../user-prefs";

describe("parseTheme / parseStartPage", () => {
  it("accept known values and null (reset)", () => {
    expect(parseTheme("light")).toEqual({ ok: true, value: "light" });
    expect(parseTheme(null)).toEqual({ ok: true, value: null });
    expect(parseStartPage("board")).toEqual({ ok: true, value: "board" });
    expect(parseStartPage(null)).toEqual({ ok: true, value: null });
  });

  it.each([["blue"], [""], [1], [{}], ["toString"]])("reject %j", v => {
    expect(parseTheme(v).ok).toBe(false);
    expect(parseStartPage(v).ok).toBe(false);
  });
});

describe("stored values", () => {
  it("ignore unknown/old entries", () => {
    expect(storedTheme("sepia")).toBeNull();
    expect(storedStartPage("/admin")).toBeNull();
    expect(storedStartPage("constructor")).toBeNull();
  });

  it("map the start page to a path, defaulting to the dashboard", () => {
    expect(startPath("backlog")).toBe("/backlog");
    expect(startPath(null)).toBe("/");
    expect(startPath("https://evil.example")).toBe("/");
  });
});

describe("isAppEntry", () => {
  const host = "board.local:3000";
  it("bookmark / typed URL → entry", () => {
    expect(isAppEntry({ host })).toBe(true);
    expect(isAppEntry({ host, referer: "https://other.example/" })).toBe(true);
  });

  it("in-app navigation → no entry", () => {
    expect(isAppEntry({ host, rsc: "1" })).toBe(false);
    expect(isAppEntry({ host, referer: `http://${host}/board` })).toBe(false);
  });

  it("broken referer counts as entry", () => {
    expect(isAppEntry({ host, referer: "::nonsense" })).toBe(true);
  });
});
