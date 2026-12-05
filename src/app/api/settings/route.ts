/**
 * GET   /api/settings → Board settings (logged-in users)
 * PATCH /api/settings → Change board settings (admin only, booleans only)
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getBoardSettings, updateBoardSettings } from "@/lib/data";
import { errorResponse, invalid } from "@/lib/api";
import { requireAdmin } from "@/lib/auth-helpers";
import { parseBoardSettingsPatch } from "@/lib/validation";

export async function GET() {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const settings = await getBoardSettings();
    return NextResponse.json(settings);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requireAdmin();
  if ("response" in guard) return guard.response;

  try {
    // Previously the raw body was merged into the stored JSON, so any key or
    // value (e.g. "showComments": "no", which is truthy) ended up in the DB.
    const parsed = parseBoardSettingsPatch(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const updated = await updateBoardSettings(parsed.value);
    return NextResponse.json(updated);
  } catch (err) {
    return errorResponse(err);
  }
}
