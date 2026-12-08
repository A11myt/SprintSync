/**
 * Calendar subscription (iCal) token of the signed-in user.
 * GET    /api/calendar → `{ token: string | null }`
 * POST   /api/calendar → `{ token }` – creates a new token (the old one stops working)
 * DELETE /api/calendar → 204 – revokes the token
 * The feed itself: GET /api/calendar/<token>.ics (see [token]/route.ts).
 */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getCalendarToken, revokeCalendarToken, rotateCalendarToken } from "@/lib/data";
import { errorResponse } from "@/lib/api";

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET() {
  try {
    const id = await userId();
    if (!id) return unauthorized();
    return NextResponse.json({ token: await getCalendarToken(id) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST() {
  try {
    const id = await userId();
    if (!id) return unauthorized();
    return NextResponse.json({ token: await rotateCalendarToken(id) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE() {
  try {
    const id = await userId();
    if (!id) return unauthorized();
    await revokeCalendarToken(id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
