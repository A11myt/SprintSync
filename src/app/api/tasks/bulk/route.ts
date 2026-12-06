/**
 * POST /api/tasks/bulk  → Set priority, assignee, epic and/or add/remove tags on several tasks
 *
 * Body: { ids: string[], set: { priority?, assignee?, epic?, addTags?, removeTags? } }
 * (`null` clears assignee/epic). All-or-nothing: unknown/archived tasks → 404,
 * unknown epic → 400, a task would end up with too many tags → 400 (with ids). New assignees are notified like with a single PATCH.
 * Response: { tasks: Task[], changed: number }. Sprint changes: /api/tasks/plan.
 */
import { NextRequest, NextResponse } from "next/server";
import { editTasks, notifyAssignee } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseBulkEdit } from "@/lib/bulk-edit";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseBulkEdit(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const { ids, set } = parsed.value;
    const actor  = session.user?.name ?? null;
    const result = await editTasks(ids, set, actor);
    if (!result.ok) {
      switch (result.reason) {
        case "epic-not-found":
          return NextResponse.json({ error: "Epic does not exist" }, { status: 400 });
        case "tasks-not-found":
          return NextResponse.json({ error: "Some tasks do not exist or are archived", ids: result.ids }, { status: 404 });
        case "too-many-tags":
          return NextResponse.json({ error: "Some tasks would have too many tags", ids: result.ids }, { status: 400 });
      }
    }
    // After the commit, one at a time; notifyAssignee never throws.
    for (const task of result.reassigned) await notifyAssignee(task, actor ?? undefined);
    return NextResponse.json({ tasks: result.tasks, changed: result.changed });
  } catch (err) {
    return errorResponse(err);
  }
}
