import { describe, expect, it } from "vitest";
import { FailureLimiter } from "../rate-limit";

function setup(maxKeys?: number) {
  let t = 0;
  const limiter = new FailureLimiter({ maxFailures: 3, windowMs: 1000, maxKeys }, () => t);
  return { limiter, advance: (ms: number) => { t += ms; } };
}

describe("FailureLimiter", () => {
  it("blocks after maxFailures within the window", () => {
    const { limiter } = setup();
    limiter.recordFailure("a");
    limiter.recordFailure("a");
    expect(limiter.isBlocked("a")).toBe(false);
    limiter.recordFailure("a");
    expect(limiter.isBlocked("a")).toBe(true);
    expect(limiter.isBlocked("b")).toBe(false);
  });

  it("unblocks once the window has passed", () => {
    const { limiter, advance } = setup();
    for (let i = 0; i < 3; i++) limiter.recordFailure("a");
    advance(999);
    expect(limiter.isBlocked("a")).toBe(true);
    advance(1);
    expect(limiter.isBlocked("a")).toBe(false);
  });

  it("reset clears the counter", () => {
    const { limiter } = setup();
    for (let i = 0; i < 3; i++) limiter.recordFailure("a");
    limiter.reset("a");
    expect(limiter.isBlocked("a")).toBe(false);
  });

  it("caps the number of tracked keys", () => {
    const { limiter } = setup(2);
    for (let i = 0; i < 3; i++) limiter.recordFailure("a");
    limiter.recordFailure("b");
    limiter.recordFailure("c"); // evicts oldest ("a")
    expect(limiter.isBlocked("a")).toBe(false);
  });
});
