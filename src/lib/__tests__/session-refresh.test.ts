import { describe, expect, it } from "vitest";
import { applyUserState } from "../session-refresh";

const baseToken = {
  id: "u1", name: "alice", role: "admin", permissions: ["delete"],
  sub: "u1", iat: 1, exp: 2, jti: "abc",
};

describe("applyUserState", () => {
  it("returns null when the user no longer exists", () => {
    expect(applyUserState(baseToken, null)).toBeNull();
  });

  it("overwrites role and permissions with the DB values (demotion)", () => {
    const next = applyUserState(baseToken, {
      id: "u1", username: "alice", role: "member", permissions: [],
    });
    expect(next?.role).toBe("member");
    expect(next?.permissions).toEqual([]);
  });

  it("picks up newly granted rights", () => {
    const next = applyUserState(
      { ...baseToken, role: "member", permissions: [] },
      { id: "u1", username: "alice", role: "admin", permissions: ["delete"] },
    );
    expect(next?.role).toBe("admin");
    expect(next?.permissions).toEqual(["delete"]);
  });

  it("keeps unrelated JWT claims and does not mutate the input", () => {
    const input = { ...baseToken };
    const next = applyUserState(input, {
      id: "u1", username: "alice", role: "member", permissions: [],
    });
    expect(next).toMatchObject({ sub: "u1", iat: 1, exp: 2, jti: "abc" });
    expect(input.role).toBe("admin");
  });

  it("copies the permissions array instead of sharing it", () => {
    const perms = ["delete"];
    const next = applyUserState(baseToken, { id: "u1", username: "alice", role: "member", permissions: perms });
    perms.push("x");
    expect(next?.permissions).toEqual(["delete"]);
  });
});
