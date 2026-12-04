/**
 * GET  /api/tasks   → All tasks (filter: ?sprint=, ?status=, ?epic=)
 * POST /api/tasks   → Create new task
 */
import { NextRequest, NextResponse } from "next/server";
import { getTasks, createTask, notifyAssignee } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseTaskCreate } from "@/lib/validation";


export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let tasks = await getTasks();

    const { searchParams } = req.nextUrl;
    const sprint = searchParams.get("sprint");
    const status = searchParams.get("status");
    const epic   = searchParams.get("epic");

    if (sprint) tasks = tasks.filter(t => t.sprint === sprint);
    if (status) tasks = tasks.filter(t => t.status === status);
    if (epic)   tasks = tasks.filter(t => t.epic   === epic);

    return NextResponse.json(tasks);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseTaskCreate(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const createdBy = session.user?.name ?? undefined;
    const task = await createTask({ ...parsed.value, createdBy });
    await notifyAssignee(task, createdBy);
    return NextResponse.json(task, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
