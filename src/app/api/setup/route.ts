/**
 * POST /api/setup → Create the first admin user.
 * Blocked once any user exists in the database.
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/api";
import { hashPassword } from "@/lib/auth-helpers";
import { validatePassword, validateUsername } from "@/lib/credentials";

export async function POST(req: NextRequest) {
  try {
    const count = await db.user.count();
    if (count > 0) {
      return NextResponse.json({ error: "Setup already completed" }, { status: 403 });
    }

    const body = await req.json();
    const u = validateUsername(body?.username);
    if (!u.ok) return NextResponse.json({ error: u.error }, { status: 400 });
    const p = validatePassword(body?.password);
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
    const username = u.value;
    const password = p.value;

    const { salt, hash } = hashPassword(password);
    const user = await db.user.create({
      data: { username, passwordHash: hash, passwordSalt: salt, role: "admin" },
    });

    return NextResponse.json(
      { id: user.id, username: user.username, role: user.role },
      { status: 201 }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
