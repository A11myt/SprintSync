import { describe, expect, it } from "vitest";
import { checkPasswordChange } from "../account";

describe("checkPasswordChange", () => {
  it("accepts a valid change", () => {
    expect(checkPasswordChange({ current: "old-secret", next: "new-secret" }))
      .toEqual({ ok: true, value: { current: "old-secret", next: "new-secret" } });
  });

  it.each([
    [null, "Invalid JSON body"],
    ["x", "Invalid JSON body"],
    [{ next: "new-secret" }, "Current password required"],
    [{ current: "", next: "new-secret" }, "Current password required"],
    [{ current: "old-secret" }, "New password required"],
    [{ current: "old-secret", next: "abc" }, "Password must be at least 6 characters"],
    [{ current: "old-secret", next: "x".repeat(257) }, "Password must be at most 256 characters"],
    [{ current: "same-secret", next: "same-secret" }, "New password must differ from the current one"],
  ])("rejects %j", (body, error) => {
    expect(checkPasswordChange(body)).toEqual({ ok: false, error });
  });
});
