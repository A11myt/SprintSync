/**
 * GET   /api/account/preferences → `{ mutedNotifications, remindDueTomorrow }`
 *       of the signed-in user
 * PATCH /api/account/preferences → body `{ mutedNotifications?: NotificationKind[],
 *       remindDueTomorrow?: boolean }`; a missing key leaves the value unchanged,
 *       the list replaces the stored one.
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { isNotFound } from "@/lib/auth-helpers";
import { parseMutedKinds, storedMutedKinds } from "@/lib/notification-prefs";
import { NOTIFICATION_KINDS } from "@/lib/notifications";

const select = { mutedNotifications: true, remindDueTomorrow: true } as const;

function view(row: { mutedNotifications: string[]; remindDueTomorrow: boolean }) {
  const muted = storedMutedKinds(row.mutedNotifications);
  return {
    mutedNotifications: NOTIFICATION_KINDS.filter(k => muted.has(k)),
    remindDueTomorrow:  row.remindDueTomorrow,
  };
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const row = await db.user.findUnique({ where: { id: session.user.id }, select });
    if (!row) return NextResponse.json({ error: "User not found" }, { status: 404 });
    return NextResponse.json(view(row));
  } catch (err) {
    console.error("Preferences read error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const data: { mutedNotifications?: string[]; remindDueTomorrow?: boolean } = {};
  if (body.mutedNotifications !== undefined) {
    const muted = parseMutedKinds(body.mutedNotifications);
    if (!muted.ok) return NextResponse.json({ error: muted.error }, { status: 400 });
    data.mutedNotifications = muted.value;
  }
  if (body.remindDueTomorrow !== undefined) {
    if (typeof body.remindDueTomorrow !== "boolean") {
      return NextResponse.json({ error: "remindDueTomorrow must be a boolean" }, { status: 400 });
    }
    data.remindDueTomorrow = body.remindDueTomorrow;
  }
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  try {
    const row = await db.user.update({ where: { id: session.user.id }, data, select });
    return NextResponse.json(view(row));
  } catch (err) {
    if (isNotFound(err)) return NextResponse.json({ error: "User not found" }, { status: 404 });
    console.error("Preferences update error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
