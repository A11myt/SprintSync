/**
 * GET    /api/invites/[token] → Validate token (public)
 * POST   /api/invites/[token] → Register user and consume token (public)
 * DELETE /api/invites/[token] → Revoke invite (admin only)
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { hashPassword, requireAdmin } from "@/lib/auth-helpers";
import { validatePassword, validateUsername } from "@/lib/credentials";

class InviteAlreadyUsedError extends Error {}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const invite = await db.invite.findUnique({ where: { token } });

  if (!invite || invite.usedAt || invite.expiresAt < new Date()) {
    return NextResponse.json({ error: "Invalid or expired invite" }, { status: 410 });
  }

  return NextResponse.json({ valid: true });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const invite = await db.invite.findUnique({ where: { token } });

  if (!invite || invite.usedAt || invite.expiresAt < new Date()) {
    return NextResponse.json({ error: "Invalid or expired invite" }, { status: 410 });
  }

  const body = await req.json().catch(() => null);
  const u = validateUsername(body?.username);
  if (!u.ok) return NextResponse.json({ error: u.error }, { status: 400 });
  const p = validatePassword(body?.password);
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  const username = u.value;
  const password = p.value;

  const existing = await db.user.findUnique({ where: { username } });
  if (existing) {
    return NextResponse.json({ error: "Username already taken" }, { status: 409 });
  }

  const { salt, hash } = hashPassword(password);

  // Consume the invite atomically: only one concurrent request can flip
  // usedAt from null, so a token cannot be used to register two accounts.
  try {
    const user = await db.$transaction(async tx => {
      const consumed = await tx.invite.updateMany({
        where: { token, usedAt: null, expiresAt: { gt: new Date() } },
        data:  { usedAt: new Date() },
      });
      if (consumed.count !== 1) throw new InviteAlreadyUsedError();
      return tx.user.create({ data: { username, passwordHash: hash, passwordSalt: salt } });
    });
    return NextResponse.json({ id: user.id, username: user.username }, { status: 201 });
  } catch (err) {
    if (err instanceof InviteAlreadyUsedError) {
      return NextResponse.json({ error: "Invalid or expired invite" }, { status: 410 });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "Username already taken" }, { status: 409 });
    }
    throw err;
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;

  const { token } = await params;

  try {
    await db.invite.delete({ where: { token } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invite not found" }, { status: 404 });
  }
}
