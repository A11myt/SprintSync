/**
 * DELETE /api/account/sessions → "sign out everywhere": ends every session
 * of the signed-in user on all devices (including this one) by bumping the
 * session version. iCal feed links are separate and stay valid.
 */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { isNotFound } from "@/lib/auth-helpers";

export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await db.user.update({
      where: { id: session.user.id },
      data:  { sessionVersion: { increment: 1 } },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (isNotFound(err)) return NextResponse.json({ error: "User not found" }, { status: 404 });
    console.error("Sign out everywhere error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
