import { describe, expect, it } from "vitest";
import { safeEqual } from "../safe-equal";

describe("safeEqual", () => {
  it("matches equal strings", () => {
    expect(safeEqual("secret-key", "secret-key")).toBe(true);
  });
  it("rejects different strings of equal length", () => {
    expect(safeEqual("secret-key", "secret-kez")).toBe(false);
  });
  it("rejects different lengths without throwing", () => {
    expect(safeEqual("", "secret-key")).toBe(false);
    expect(safeEqual("secret-key-longer", "secret-key")).toBe(false);
  });
});
