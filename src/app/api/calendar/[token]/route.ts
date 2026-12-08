/**
 * GET /api/calendar/<token>.ics[?mine=1] – iCal feed for calendar apps.
 * No session: the secret token (see /api/calendar) identifies the user.
 * `mine=1` limits tasks to the token owner's; sprints are always included.
 * Unknown/revoked tokens → 404 (same as a malformed one, nothing to probe).
 */
import { NextRequest, NextResponse } from "next/server";
import { getCalendarFeed } from "@/lib/data";
import { errorResponse } from "@/lib/api";
import { buildCalendar, parseFeedToken } from "@/lib/ical";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const token = parseFeedToken((await params).token);
    const feed  = token ? await getCalendarFeed(token) : null;
    if (!feed) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const mine  = req.nextUrl.searchParams.get("mine") === "1";
    const tasks = mine ? feed.tasks.filter(t => t.assignee === feed.username) : feed.tasks;
    const ics = buildCalendar({
      tasks,
      sprints:      feed.sprints,
      name:         `SprintSync – ${feed.username}${mine ? " (mine)" : ""}`,
      appUrl:       (process.env.AUTH_URL ?? req.nextUrl.origin).replace(/\/+$/, ""),
      sprintTitles: new Map(feed.sprints.map(s => [s.id, s.title])),
      epicTitles:   new Map(feed.epics.map(e => [e.id, e.title])),
    });
    return new NextResponse(ics, {
      headers: {
        "Content-Type":        "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="sprintsync.ics"',
        "Cache-Control":       "private, max-age=300",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
