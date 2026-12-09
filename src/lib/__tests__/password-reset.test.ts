import { describe, expect, it } from "vitest";
import { hashResetToken, isResetToken, isResetUsable, newResetToken } from "../password-reset";

describe("password reset tokens", () => {
  it("creates random 64-hex tokens and stores only their hash", () => {
    const a = newResetToken();
    const b = newResetToken();
    expect(isResetToken(a.token)).toBe(true);
    expect(a.token).not.toBe(b.token);
    expect(a.tokenHash).toBe(hashResetToken(a.token));
    expect(a.tokenHash).not.toContain(a.token);
  });

  it("rejects malformed tokens before any lookup", () => {
    expect(isResetToken("abc")).toBe(false);
    expect(isResetToken("G".repeat(64))).toBe(false);
    expect(isResetToken("A".repeat(64))).toBe(false);
    expect(isResetToken(undefined)).toBe(false);
  });

  it("is usable only before expiry and before use", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    const later = new Date("2026-12-10T12:00:00Z");
    expect(isResetUsable({ expiresAt: later, usedAt: null }, now)).toBe(true);
    expect(isResetUsable({ expiresAt: now, usedAt: null }, now)).toBe(false);
    expect(isResetUsable({ expiresAt: later, usedAt: now }, now)).toBe(false);
    expect(isResetUsable(null, now)).toBe(false);
  });
});
