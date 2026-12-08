import { describe, expect, it } from "vitest";
import { buildCalendar, escapeText, foldLine, parseFeedToken, stampValue } from "../ical";

const token = "abcdefghijklmnopqrstuvwxyz012-_9";

describe("feed token", () => {
  it("accepts 32 url-safe chars, with or without .ics", () => {
    expect(parseFeedToken(token)).toBe(token);
    expect(parseFeedToken(`${token}.ics`)).toBe(token);
    expect(parseFeedToken("short")).toBeNull();
    expect(parseFeedToken(`${token.slice(1)}/`)).toBeNull();
  });
});

describe("text helpers", () => {
  it("escapes special characters", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("folds long lines at 75 octets without splitting characters", () => {
    const line = "SUMMARY:" + "ä".repeat(60);
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
    expect(foldLine("short")).toBe("short");
  });

  it("formats UTC stamps", () => {
    expect(stampValue(new Date("2026-12-08T10:15:30.123Z"))).toBe("20261208T101530Z");
  });
});

describe("buildCalendar", () => {
  const ics = buildCalendar({
    name: "SprintSync – anna",
    now:  new Date("2026-12-08T00:00:00Z"),
    appUrl: "https://board.example",
    tasks: [
      { id: "t1", title: "Ship, finally", status: "todo", priority: "urgent", due: "2026-12-31", assignee: "anna", sprint: "s1" },
      { id: "t2", title: "Old", status: "done", priority: "low", due: "2026-12-01" },
      { id: "t3", title: "No date", status: "todo", priority: "medium", due: null },
    ],
    sprints: [
      { id: "s1", title: "Sprint 12", goal: "Release", status: "active", startDate: "2026-12-01", endDate: "2026-12-14" },
      { id: "s2", title: "Undated", status: "planned", startDate: "", endDate: "" },
    ],
    sprintTitles: new Map([["s1", "Sprint 12"]]),
  });
  const lines = ics.split("\r\n");
  // Long lines are folded; content checks look at the unfolded text.
  const flat = ics.replace(/\r\n /g, "");

  it("is a CRLF calendar with one event per dated task and sprint", () => {
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(lines.filter(l => l === "BEGIN:VEVENT")).toHaveLength(3);
    expect(ics).not.toContain("No date");
    expect(ics).not.toContain("Undated");
  });

  it("writes tasks as all-day events with an exclusive end", () => {
    expect(ics).toContain("UID:task-t1@sprintsync");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101");
    expect(ics).toContain("SUMMARY:Ship\\, finally");
    expect(ics).toContain("PRIORITY:1");
    expect(flat).toContain("DESCRIPTION:Status: To Do\\nPriority: urgent\\nAssignee: @anna\\nSprint: Sprint 12");
    expect(ics).toContain("URL:https://board.example/calendar?month=2026-12");
    expect(ics).toContain("SUMMARY:✓ Old");
  });

  it("writes sprints from start through end date", () => {
    expect(ics).toContain("UID:sprint-s1@sprintsync");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20261215");
    expect(ics).toContain("SUMMARY:Sprint: Sprint 12");
    expect(ics).toContain("DESCRIPTION:Goal: Release");
  });
});
