/**
 * GET  /api/notifications       → Notifications for the current user (newest first)
 * POST /api/notifications       → Mark as read: empty body = all, `{ ids: string[] }` = only those
 */
import { NextRequest, NextResponse } from "next/server";
import { getNotifications, markNotificationsRead } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseMarkRead } from "@/lib/notifications";

export async function GET() {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    return NextResponse.json(await getNotifications(session.user.name!));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // An empty body keeps the old "mark all" behaviour for existing clients.
    const text   = await req.text();
    const parsed = parseMarkRead(text.trim() ? JSON.parse(text) : undefined);
    if (!parsed.ok) return invalid(parsed.errors);

    if (parsed.value.ids) await markNotificationsRead(session.user.name!, parsed.value.ids);
    else                  await markNotificationsRead(session.user.name!);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
