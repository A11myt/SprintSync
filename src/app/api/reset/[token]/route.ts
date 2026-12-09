/**
 * POST /api/reset/[token] → set a new password with a one-time reset link
 * (public, the token is the secret). Body `{ password }`. Consumes the link,
 * ends all sessions of the user and returns `{ username }` so the client can
 * sign in right away. Unknown, used or expired links → 410.
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth-helpers";
import { validatePassword } from "@/lib/credentials";
import { hashResetToken, isResetToken } from "@/lib/password-reset";

class LinkGoneError extends Error {}
const GONE = () => NextResponse.json({ error: "Invalid or expired reset link" }, { status: 410 });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  if (!isResetToken(token)) return GONE();

  const body = await req.json().catch(() => null);
  const p = validatePassword(body?.password);
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });

  const tokenHash = hashResetToken(token);
  const { salt, hash } = hashPassword(p.value);
  try {
    const username = await db.$transaction(async tx => {
      // Only one concurrent request can flip usedAt from null.
      const now = new Date();
      const consumed = await tx.passwordReset.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data:  { usedAt: now },
      });
      if (consumed.count !== 1) throw new LinkGoneError();
      const reset = await tx.passwordReset.findUnique({ where: { tokenHash }, select: { userId: true } });
      if (!reset) throw new LinkGoneError();
      const user = await tx.user.update({
        where:  { id: reset.userId },
        data:   { passwordHash: hash, passwordSalt: salt, sessionVersion: { increment: 1 } },
        select: { username: true },
      });
      return user.username;
    });
    return NextResponse.json({ username });
  } catch (err) {
    if (err instanceof LinkGoneError) return GONE();
    console.error("Password reset error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
