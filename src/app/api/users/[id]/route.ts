/**
 * PATCH  /api/users/[id] → Update role or password (admin only); a new
 *                           password also ends all sessions of that user
 * DELETE /api/users/[id] → Delete user (admin only, cannot delete self)
 *
 * The last remaining admin can neither be demoted nor deleted, otherwise
 * nobody could reach the admin area any more.
 */
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword, requireAdmin, isNotFound } from "@/lib/auth-helpers";
import { removesLastAdmin, validatePassword, type UserChange } from "@/lib/credentials";

class LastAdminError extends Error {}

const LAST_ADMIN_RESPONSE = () =>
  NextResponse.json({ error: "Cannot remove the last admin" }, { status: 409 });

/** Concurrent admin changes are retried by the client; tell it so. */
const isSerializationFailure = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";

/**
 * Runs `apply` in a serializable transaction after checking that `change`
 * keeps at least one admin. Serializable isolation prevents two admins from
 * demoting each other at the same time and ending up with none.
 */
async function withAdminGuard<T>(
  id: string,
  change: UserChange,
  apply: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return db.$transaction(async tx => {
    const target = await tx.user.findUnique({ where: { id }, select: { role: true } });
    if (target) {
      const adminCount = await tx.user.count({ where: { role: "admin" } });
      if (removesLastAdmin(target.role, change, adminCount)) throw new LastAdminError();
    }
    // Missing user: let `apply` raise P2025 → 404.
    return apply(tx);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

type Role = "admin" | "member";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const data: {
    role?: Role; passwordHash?: string; passwordSalt?: string; permissions?: string[];
    sessionVersion?: { increment: number };
  } = {};

  if (body.role !== undefined) {
    if (body.role !== "admin" && body.role !== "member") {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }
    data.role = body.role;
  }

  if (body.permissions !== undefined) {
    if (!Array.isArray(body.permissions) || body.permissions.some((p: unknown) => typeof p !== "string")) {
      return NextResponse.json({ error: "Invalid permissions" }, { status: 400 });
    }
    const allowed = ["canDelete"];
    const invalid = body.permissions.filter((p: string) => !allowed.includes(p));
    if (invalid.length > 0) {
      return NextResponse.json({ error: `Unknown permissions: ${invalid.join(", ")}` }, { status: 400 });
    }
    data.permissions = body.permissions;
  }

  if (body.password !== undefined) {
    const p = validatePassword(body.password);
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
    const { salt, hash } = hashPassword(p.value);
    data.passwordHash = hash;
    data.passwordSalt = salt;
    data.sessionVersion = { increment: 1 };
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  try {
    const select = { id: true, username: true, role: true, permissions: true, createdAt: true } as const;
    const user = data.role !== undefined
      ? await withAdminGuard(id, { kind: "role", role: data.role }, tx =>
          tx.user.update({ where: { id }, data, select }))
      : await db.user.update({ where: { id }, data, select });
    return NextResponse.json(user);
  } catch (err) {
    if (err instanceof LastAdminError) return LAST_ADMIN_RESPONSE();
    if (isSerializationFailure(err)) {
      return NextResponse.json({ error: "Concurrent update, please retry" }, { status: 409 });
    }
    if (isNotFound(err)) return NextResponse.json({ error: "User not found" }, { status: 404 });
    console.error("User update error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;

  const { id } = await params;

  if (guard.session.user.id === id) {
    return NextResponse.json({ error: "Cannot delete your own account" }, { status: 400 });
  }

  try {
    await withAdminGuard(id, { kind: "delete" }, tx => tx.user.delete({ where: { id } }));
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof LastAdminError) return LAST_ADMIN_RESPONSE();
    if (isSerializationFailure(err)) {
      return NextResponse.json({ error: "Concurrent update, please retry" }, { status: 409 });
    }
    if (isNotFound(err)) return NextResponse.json({ error: "User not found" }, { status: 404 });
    console.error("User delete error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
