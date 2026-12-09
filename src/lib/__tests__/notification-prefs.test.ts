import { describe, expect, it } from "vitest";
import { parseMutedKinds, storedMutedKinds, withoutMuted } from "../notification-prefs";
import type { NotificationKind } from "../notifications";

describe("parseMutedKinds", () => {
  it("accepts known kinds, drops duplicates, keeps the canonical order", () => {
    expect(parseMutedKinds(["due", "comment", "due"])).toEqual({ ok: true, value: ["comment", "due"] });
    expect(parseMutedKinds([])).toEqual({ ok: true, value: [] });
  });

  it("rejects non-arrays and unknown kinds", () => {
    expect(parseMutedKinds("due")).toEqual({ ok: false, error: "mutedNotifications must be an array" });
    expect(parseMutedKinds(null)).toEqual({ ok: false, error: "mutedNotifications must be an array" });
    expect(parseMutedKinds(["due", "spam", 3])).toEqual({ ok: false, error: "Unknown notification kinds: spam, 3" });
  });
});

describe("storedMutedKinds", () => {
  it("ignores unknown entries and odd values", () => {
    expect([...storedMutedKinds(["mention", "old-kind"])]).toEqual(["mention"]);
    expect(storedMutedKinds(null).size).toBe(0);
  });
});

describe("withoutMuted", () => {
  const d = (recipient: string, kind: NotificationKind) => ({ recipient, kind });

  it("drops only the muted kinds of each recipient", () => {
    const muted = new Map([["ada", new Set<NotificationKind>(["comment"])], ["bob", new Set<NotificationKind>()]]);
    const drafts = [d("ada", "comment"), d("ada", "mention"), d("bob", "comment"), d("ghost", "assigned")];
    expect(withoutMuted(drafts, muted)).toEqual([d("ada", "mention"), d("bob", "comment"), d("ghost", "assigned")]);
  });
});
