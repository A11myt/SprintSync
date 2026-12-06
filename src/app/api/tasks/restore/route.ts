/**
 * POST /api/tasks/restore → Un-archive several tasks at once
 *
 * Body: { ids: string[] }. Same right as restoring a single task (admin or
 * `canDelete`). Tasks of a closed sprint go back to the backlog. All-or-nothing:
 * unknown/not archived tasks → 404 with their ids.
 * Response: { restored: number, toBacklog: number }.
 */
import { NextRequest, NextResponse } from "next/server";
import { restoreTasks } from "@/lib/data";
import { auth } from "@/auth";
import { canDelete } from "@/lib/permissions";
import { errorResponse, invalid } from "@/lib/api";
import { parseBulkIds } from "@/lib/bulk-plan";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!canDelete(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const parsed = parseBulkIds(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const result = await restoreTasks(parsed.value.ids, session.user?.name ?? null);
    if (!result.ok) {
      return NextResponse.json({ error: "Some tasks do not exist or are not archived", ids: result.ids }, { status: 404 });
    }
    return NextResponse.json({ restored: result.restored, toBacklog: result.toBacklog });
  } catch (err) {
    return errorResponse(err);
  }
}
