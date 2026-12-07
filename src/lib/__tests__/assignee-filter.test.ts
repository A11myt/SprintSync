import { describe, expect, it } from "vitest";
import {
  ASSIGNEE_ME,
  ASSIGNEE_NONE,
  assigneeOptions,
  matchesAssignee,
  toggleAssigneeFilter,
} from "../assignee-filter";

describe("matchesAssignee", () => {
  const anna = { assignee: "anna" };
  const none = { assignee: undefined };
  const blank = { assignee: "  " };

  it("matches everything without a filter", () => {
    expect(matchesAssignee(anna, "", "ben")).toBe(true);
    expect(matchesAssignee(none, "", "ben")).toBe(true);
  });

  it("matches a specific user exactly", () => {
    expect(matchesAssignee(anna, "anna", "ben")).toBe(true);
    expect(matchesAssignee(anna, "ben", "ben")).toBe(false);
    expect(matchesAssignee(none, "anna", "ben")).toBe(false);
  });

  it("'me' resolves to the signed-in user", () => {
    expect(matchesAssignee(anna, ASSIGNEE_ME, "anna")).toBe(true);
    expect(matchesAssignee(anna, ASSIGNEE_ME, "ben")).toBe(false);
  });

  it("'me' without a known user matches nothing", () => {
    expect(matchesAssignee(anna, ASSIGNEE_ME, undefined)).toBe(false);
    expect(matchesAssignee(none, ASSIGNEE_ME, "")).toBe(false);
  });

  it("'unassigned' matches missing, null and blank assignees", () => {
    expect(matchesAssignee(none, ASSIGNEE_NONE, "ben")).toBe(true);
    expect(matchesAssignee({ assignee: null }, ASSIGNEE_NONE, "ben")).toBe(true);
    expect(matchesAssignee(blank, ASSIGNEE_NONE, "ben")).toBe(true);
    expect(matchesAssignee(anna, ASSIGNEE_NONE, "ben")).toBe(false);
  });
});

describe("assigneeOptions", () => {
  it("merges users and task assignees, sorted, without the current user", () => {
    const tasks = [{ assignee: "zoe" }, { assignee: "Anna" }, { assignee: null }, {}];
    expect(assigneeOptions(["ben", "me", "Anna"], tasks, "me")).toEqual(["Anna", "ben", "zoe"]);
  });

  it("keeps a persisted filter for a user that no longer exists", () => {
    expect(assigneeOptions(["ben"], [], "me", "gone")).toEqual(["ben", "gone"]);
  });

  it("does not add the special tokens as names", () => {
    expect(assigneeOptions(["ben"], [], "me", ASSIGNEE_ME)).toEqual(["ben"]);
    expect(assigneeOptions(["ben"], [], "me", ASSIGNEE_NONE)).toEqual(["ben"]);
  });

  it("keeps everyone when the current user is unknown", () => {
    expect(assigneeOptions(["ben", "anna"], [], undefined)).toEqual(["anna", "ben"]);
  });
});

describe("toggleAssigneeFilter", () => {
  it("selects the clicked person, clicking again clears", () => {
    expect(toggleAssigneeFilter("", "anna", "me")).toBe("anna");
    expect(toggleAssigneeFilter("anna", "anna", "me")).toBe("");
  });

  it("switches between people", () => {
    expect(toggleAssigneeFilter("ben", "anna", "me")).toBe("anna");
  });

  it("clicking yourself selects and clears 'me'", () => {
    expect(toggleAssigneeFilter("", "me", "me")).toBe(ASSIGNEE_ME);
    expect(toggleAssigneeFilter(ASSIGNEE_ME, "me", "me")).toBe("");
  });
});
