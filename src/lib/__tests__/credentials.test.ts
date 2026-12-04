import { describe, expect, it } from "vitest";
import {
  PASSWORD_MAX_LENGTH, USERNAME_MAX_LENGTH,
  removesLastAdmin, validatePassword, validateUsername,
} from "../credentials";

describe("validateUsername", () => {
  it("trims and accepts normal names", () => {
    expect(validateUsername("  jason ")).toEqual({ ok: true, value: "jason" });
  });
  it("rejects missing, empty and non-string values", () => {
    for (const v of [undefined, null, "", "   ", 42]) {
      expect(validateUsername(v).ok).toBe(false);
    }
  });
  it("rejects overly long names and control characters", () => {
    expect(validateUsername("a".repeat(USERNAME_MAX_LENGTH)).ok).toBe(true);
    expect(validateUsername("a".repeat(USERNAME_MAX_LENGTH + 1)).ok).toBe(false);
    expect(validateUsername("bad\nname").ok).toBe(false);
  });
});

describe("validatePassword", () => {
  it("requires at least 6 characters", () => {
    expect(validatePassword("12345").ok).toBe(false);
    expect(validatePassword("123456")).toEqual({ ok: true, value: "123456" });
  });
  it("does not trim passwords", () => {
    expect(validatePassword("  pw  ")).toEqual({ ok: true, value: "  pw  " });
  });
  it("rejects missing, non-string and overly long passwords", () => {
    expect(validatePassword(undefined).ok).toBe(false);
    expect(validatePassword(123456).ok).toBe(false);
    expect(validatePassword("x".repeat(PASSWORD_MAX_LENGTH + 1)).ok).toBe(false);
  });
});

describe("removesLastAdmin", () => {
  it("blocks deleting or demoting the only admin", () => {
    expect(removesLastAdmin("admin", { kind: "delete" }, 1)).toBe(true);
    expect(removesLastAdmin("admin", { kind: "role", role: "member" }, 1)).toBe(true);
  });
  it("allows it when another admin exists", () => {
    expect(removesLastAdmin("admin", { kind: "delete" }, 2)).toBe(false);
    expect(removesLastAdmin("admin", { kind: "role", role: "member" }, 2)).toBe(false);
  });
  it("ignores members and no-op role changes", () => {
    expect(removesLastAdmin("member", { kind: "delete" }, 1)).toBe(false);
    expect(removesLastAdmin("admin", { kind: "role", role: "admin" }, 1)).toBe(false);
  });
});
