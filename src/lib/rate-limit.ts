/**
 * Small in-memory fixed-window limiter for failed login attempts.
 *
 * Pure and clock-injectable so it can be unit-tested. State lives in the
 * process: fine for the single-instance self-hosted setup, but it resets on
 * restart and is not shared between multiple instances.
 */

export type LimiterOptions = {
  /** Failed attempts allowed per window before the key is blocked. */
  maxFailures: number;
  windowMs: number;
  /** Upper bound on tracked keys to cap memory usage. */
  maxKeys?: number;
};

type Entry = { failures: number; windowStart: number };

export class FailureLimiter {
  private entries = new Map<string, Entry>();
  private readonly maxKeys: number;

  constructor(private readonly opts: LimiterOptions, private readonly now: () => number = Date.now) {
    this.maxKeys = opts.maxKeys ?? 10_000;
  }

  private current(key: string): Entry | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (this.now() - e.windowStart >= this.opts.windowMs) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }

  /** True while `key` has used up its failed attempts for the current window. */
  isBlocked(key: string): boolean {
    const e = this.current(key);
    return !!e && e.failures >= this.opts.maxFailures;
  }

  recordFailure(key: string): void {
    const e = this.current(key);
    if (e) {
      e.failures++;
      return;
    }
    if (this.entries.size >= this.maxKeys) this.prune();
    if (this.entries.size >= this.maxKeys) {
      // Still full: drop the oldest entry (Map keeps insertion order).
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { failures: 1, windowStart: this.now() });
  }

  /** Clears the counter, e.g. after a successful login. */
  reset(key: string): void {
    this.entries.delete(key);
  }

  private prune(): void {
    const t = this.now();
    for (const [k, e] of this.entries) {
      if (t - e.windowStart >= this.opts.windowMs) this.entries.delete(k);
    }
  }
}
