/**
 * GET  /api/tasks/[id]/comments  → List comments for a task
 * POST /api/tasks/[id]/comments  → Add a comment + notify assignee, creator and @mentioned users
 */
import { NextRequest, NextResponse } from "next/server";
import { getComments, createComment, getTask, notifyCommentRecipients } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse } from "@/lib/api";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    return NextResponse.json(await getComments(id));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id }   = await params;
    const { body } = (await req.json().catch(() => null)) ?? {};
    if (typeof body !== "string" || !body.trim()) {
      return NextResponse.json({ error: "Body required" }, { status: 400 });
    }

    // Check first: a comment on a missing task would otherwise fail on the
    // foreign key and surface as a generic error.
    const task = await getTask(id);
    if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });

    const author  = session.user.name!;
    const text    = body.trim();
    const comment = await createComment(id, author, text);
    await notifyCommentRecipients(task, author, text);

    return NextResponse.json(comment, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
