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

  describe("session version", () => {
    const user = { id: "u1", username: "alice", role: "admin", permissions: ["delete"] };

    it("treats tokens without sv as version 0", () => {
      expect(applyUserState(baseToken, { ...user, sessionVersion: 0 })).not.toBeNull();
      expect(applyUserState(baseToken, { ...user, sessionVersion: 1 })).toBeNull();
    });

    it("keeps tokens of the current version and drops older ones", () => {
      expect(applyUserState({ ...baseToken, sv: 3 }, { ...user, sessionVersion: 3 })).not.toBeNull();
      expect(applyUserState({ ...baseToken, sv: 2 }, { ...user, sessionVersion: 3 })).toBeNull();
    });

    it("rejects malformed sv values once the version was bumped", () => {
      expect(applyUserState({ ...baseToken, sv: "3" }, { ...user, sessionVersion: 3 })).toBeNull();
    });

    it("skips the check when the version was not loaded", () => {
      expect(applyUserState({ ...baseToken, sv: 9 }, user)).not.toBeNull();
    });
  });
});

describe("applyUserState: personal preferences", () => {
  const token = { id: "u1", name: "alice", role: "member", permissions: [], theme: "dark", startPage: null };
  const user  = { id: "u1", username: "alice", role: "member", permissions: [] };

  it("copies theme and start page from the DB when loaded", () => {
    const next = applyUserState(token, { ...user, theme: "light", startPage: "board" });
    expect(next).toMatchObject({ theme: "light", startPage: "board" });
  });

  it("clears them when reset to null", () => {
    expect(applyUserState(token, { ...user, theme: null, startPage: null })).toMatchObject({ theme: null });
  });

  it("leaves the claims alone when the caller did not load them", () => {
    expect(applyUserState(token, user)).toMatchObject({ theme: "dark", startPage: null });
  });
});
