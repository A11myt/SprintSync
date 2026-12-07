import { afterEach, describe, expect, it, vi } from "vitest";
import { toApiError } from "../api-errors";

describe("toApiError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("maps invalid JSON to 400", () => {
    expect(toApiError(new SyntaxError("Unexpected token"))).toEqual({ status: 400, error: "Invalid JSON" });
  });

  it("maps known Prisma codes", () => {
    expect(toApiError({ code: "P2025" }).status).toBe(404);
    expect(toApiError({ code: "P2003" }).status).toBe(400);
    expect(toApiError({ code: "P2002" }).status).toBe(409);
    expect(toApiError({ code: "P2034" }).status).toBe(409);
  });

  it("hides internal messages for unknown errors", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = toApiError(new Error('relation "Task" does not exist at db.internal:5432'));
    expect(res).toEqual({ status: 500, error: "Internal server error" });
    expect(log).toHaveBeenCalledOnce();
  });
});
