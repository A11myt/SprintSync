/**
 * POST /api/setup → Create the first admin user.
 * Blocked once any user exists in the database.
 *
 * The "no user yet" check and the insert run in one serializable transaction:
 * two parallel setup requests would otherwise both see an empty table and
 * create two admins. Postgres aborts one of them (P2034), which is answered
 * like a closed setup.
 */
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/api";
import { hashPassword } from "@/lib/auth-helpers";
import { validatePassword, validateUsername } from "@/lib/credentials";

class SetupClosedError extends Error {}

const SETUP_CLOSED = () =>
  NextResponse.json({ error: "Setup already completed" }, { status: 403 });

const isSerializationFailure = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";

export async function POST(req: NextRequest) {
  try {
    // Cheap early exit without parsing/hashing once setup is done.
    if ((await db.user.count()) > 0) return SETUP_CLOSED();

    const body = await req.json();
    const u = validateUsername(body?.username);
    if (!u.ok) return NextResponse.json({ error: u.error }, { status: 400 });
    const p = validatePassword(body?.password);
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
    const username = u.value;

    const { salt, hash } = hashPassword(p.value);
    const user = await db.$transaction(async tx => {
      if ((await tx.user.count()) > 0) throw new SetupClosedError();
      return tx.user.create({
        data: { username, passwordHash: hash, passwordSalt: salt, role: "admin" },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return NextResponse.json(
      { id: user.id, username: user.username, role: user.role },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof SetupClosedError || isSerializationFailure(err)) return SETUP_CLOSED();
    return errorResponse(err);
  }
}
