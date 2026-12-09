/**
 * POST /api/users/[id]/reset-link → one-time password reset link for that
 * user (admin only). Response `{ token, expiresAt }`; the client builds
 * `/reset/<token>`. Older unused links of the user are replaced.
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth-helpers";
import { RESET_LINK_TTL_MS, newResetToken } from "@/lib/password-reset";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;
  const { id } = await params;

  try {
    const user = await db.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    const { token, tokenHash } = newResetToken();
    const expiresAt = new Date(Date.now() + RESET_LINK_TTL_MS);
    await db.$transaction([
      db.passwordReset.deleteMany({ where: { userId: id, usedAt: null } }),
      db.passwordReset.create({
        data: { tokenHash, userId: id, createdBy: guard.session.user.name ?? null, expiresAt },
      }),
    ]);
    return NextResponse.json({ token, expiresAt: expiresAt.toISOString() }, { status: 201 });
  } catch (err) {
    console.error("Reset link error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
