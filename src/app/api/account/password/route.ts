/**
 * POST /api/account/password → change the signed-in user's own password.
 * Body: `{ current, next }`. The current password must be correct
 * (403 otherwise); after 5 wrong attempts within 15 minutes → 429.
 *
 * Bumps the session version, so every existing session of this user –
 * including the current one – ends; the client signs in again with the new
 * password right away (AccountClient).
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth-helpers";
import { checkPasswordChange } from "@/lib/account";
import { FailureLimiter } from "@/lib/rate-limit";

// Keyed by user id; kept on globalThis so dev hot reloads don't reset it.
const g = globalThis as unknown as { accountPasswordLimiter?: FailureLimiter };
const limiter = (g.accountPasswordLimiter ??= new FailureLimiter({
  maxFailures: 5,
  windowMs:    15 * 60 * 1000,
}));

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = session.user.id;

  const check = checkPasswordChange(await req.json().catch(() => null));
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  if (limiter.isBlocked(id)) {
    return NextResponse.json({ error: "Too many wrong attempts, try again later" }, { status: 429 });
  }

  try {
    const user = await db.user.findUnique({
      where:  { id },
      select: { passwordHash: true, passwordSalt: true },
    });
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    if (!verifyPassword(check.value.current, user.passwordSalt, user.passwordHash)) {
      limiter.recordFailure(id);
      return NextResponse.json({ error: "Current password is wrong" }, { status: 403 });
    }
    limiter.reset(id);

    const { salt, hash } = hashPassword(check.value.next);
    await db.user.update({ where: { id }, data: {
      passwordHash: hash, passwordSalt: salt, sessionVersion: { increment: 1 },
    } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Password change error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
