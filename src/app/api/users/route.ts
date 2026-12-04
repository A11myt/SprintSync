/**
 * GET  /api/users → List users (without hash/salt)
 * POST /api/users → Create member user (admin only; the UI uses invites instead)
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { hashPassword, requireAdmin } from "@/lib/auth-helpers";

export async function GET() {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const users = await db.user.findMany({
      orderBy: { createdAt: "asc" },
      select:  { id: true, username: true, role: true, createdAt: true },
    });
    return NextResponse.json(users);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  // Previously any logged-in member could create accounts here, bypassing
  // the invite flow. First-user creation is handled by /api/setup.
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;

  try {
    const body = await req.json();
    const username = body.username?.trim();
    const password = body.password;

    if (!username || !password) {
      return NextResponse.json({ error: "username and password required" }, { status: 400 });
    }

    const existing = await db.user.findUnique({ where: { username } });
    if (existing) {
      return NextResponse.json({ error: "Username already taken" }, { status: 409 });
    }

    const { salt, hash } = hashPassword(password);
    const user = await db.user.create({
      data: { username, passwordHash: hash, passwordSalt: salt, role: "member" },
    });

    return NextResponse.json(
      { id: user.id, username: user.username, role: user.role },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
