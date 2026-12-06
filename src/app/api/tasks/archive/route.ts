/**
 * POST /api/tasks/archive  → Archive several tasks at once
 *
 * Body: { ids: string[] }. Same right as archiving a single task (admin or
 * `canDelete`). All-or-nothing: unknown/already archived tasks → 404 with
 * their ids. Response: { archived: number }. Undo: POST /api/tasks/[id]/restore.
 */
import { NextRequest, NextResponse } from "next/server";
import { archiveTasks } from "@/lib/data";
import { auth } from "@/auth";
import { canDelete } from "@/lib/permissions";
import { errorResponse, invalid } from "@/lib/api";
import { parseBulkArchive } from "@/lib/bulk-plan";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!canDelete(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const parsed = parseBulkArchive(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const result = await archiveTasks(parsed.value.ids, session.user?.name ?? null);
    if (!result.ok) {
      return NextResponse.json({ error: "Some tasks do not exist or are archived", ids: result.ids }, { status: 404 });
    }
    return NextResponse.json({ archived: result.archived });
  } catch (err) {
    return errorResponse(err);
  }
}
