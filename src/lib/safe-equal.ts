import crypto from "node:crypto";

/**
 * Constant-time string comparison (for API keys, tokens).
 * Hashing both sides first gives equal-length buffers, so timingSafeEqual
 * never throws and the length of the secret does not leak.
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
