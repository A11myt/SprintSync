/**
 * GET  /api/notifications                → Newest page of the current user's notifications
 * GET  /api/notifications?before=<id>    → Next older page after that notification
 * GET  /api/notifications?count=unread   → `{ unread: number }` (all, not just one page)
 *      `&today=YYYY-MM-DD` (viewer's local day) first creates due-date reminders
 *      for the user's tasks due today/overdue (see ensureDueReminders)
 * POST /api/notifications       → Mark as read: empty body = all, `{ ids: string[] }` = only those
 */
import { NextRequest, NextResponse } from "next/server";
import { countUnreadNotifications, ensureDueReminders, getNotifications, markNotificationsRead } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseMarkRead, parseNotificationQuery } from "@/lib/notifications";

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const query = parseNotificationQuery(req.nextUrl.searchParams);
    if (!query.ok) return invalid(query.errors);

    const me = session.user.name!;
    if (query.value.today) await ensureDueReminders(me, query.value.today);
    if (query.value.mode === "count") {
      return NextResponse.json({ unread: await countUnreadNotifications(me) });
    }
    return NextResponse.json(
      query.value.before ? await getNotifications(me, query.value.before) : await getNotifications(me),
    );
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
