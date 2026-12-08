import { describe, expect, it } from "vitest";
import { addDays, compareDue, daysBetween, dueLabel, dueState, isDay, localDay, matchesDue } from "../due";

const today = "2026-12-08";

describe("day helpers", () => {
  it("validates day strings", () => {
    expect(isDay("2026-12-08")).toBe(true);
    expect(isDay("2026-13-40")).toBe(false);
    expect(isDay("08.12.2026")).toBe(false);
    expect(isDay(null)).toBe(false);
  });

  it("adds days across month/year and DST boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween(today, "2026-12-01")).toBe(-7);
  });

  it("formats the local day", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("dueState", () => {
  it("classifies relative to today", () => {
    expect(dueState({ due: "2026-12-07" }, today)).toBe("overdue");
    expect(dueState({ due: today }, today)).toBe("today");
    expect(dueState({ due: "2026-12-11" }, today)).toBe("soon");
    expect(dueState({ due: "2026-12-12" }, today)).toBe("later");
    expect(dueState({ due: null }, today)).toBe("none");
    expect(dueState({ due: "garbage" }, today)).toBe("none");
  });

  it("never marks done tasks overdue", () => {
    expect(dueState({ due: "2026-01-01", status: "done" }, today)).toBe("done");
  });
});

describe("dueLabel", () => {
  it("uses relative words near today", () => {
    expect(dueLabel("2026-12-05", today)).toBe("3d overdue");
    expect(dueLabel("2026-12-07", today)).toBe("1d overdue");
    expect(dueLabel(today, today)).toBe("today");
    expect(dueLabel("2026-12-09", today)).toBe("tomorrow");
    expect(dueLabel("2026-12-10", today)).toBe("in 2d");
  });

  it("falls back to the date, with year only when it differs", () => {
    expect(dueLabel("2026-12-24", today)).toBe("12-24");
    expect(dueLabel("2027-01-15", today)).toBe("2027-01-15");
    expect(dueLabel("2026-12-01", today, "done")).toBe("12-01");
  });
});

describe("matchesDue", () => {
  const tasks = {
    past:   { due: "2026-12-01" },
    now:    { due: today },
    week:   { due: "2026-12-15" },
    later:  { due: "2026-12-16" },
    none:   { due: null },
    done:   { due: "2026-12-01", status: "done" },
  };
  const pick = (filter: string) =>
    Object.entries(tasks).filter(([, t]) => matchesDue(t, filter, today)).map(([k]) => k);

  it("filters by due window, ignoring done tasks for date windows", () => {
    expect(pick("overdue")).toEqual(["past"]);
    expect(pick("today")).toEqual(["past", "now"]);
    expect(pick("week")).toEqual(["past", "now", "week"]);
    expect(pick("none")).toEqual(["none"]);
    expect(pick("any")).toEqual(["past", "now", "week", "later", "done"]);
  });

  it("matches everything without or with an unknown filter", () => {
    expect(pick("")).toHaveLength(6);
    expect(pick("bogus")).toHaveLength(6);
  });
});

describe("compareDue", () => {
  it("sorts by date, tasks without date last", () => {
    const list = [{ due: null }, { due: "2026-12-10" }, { due: "2026-12-01" }];
    expect([...list].sort(compareDue).map(t => t.due)).toEqual(["2026-12-01", "2026-12-10", null]);
  });
});
