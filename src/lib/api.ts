/**
 * api.ts
 * Small NextResponse helpers shared by the API routes.
 */
import { NextResponse } from "next/server";
import { toApiError } from "./api-errors";

/** 400 with the list of validation errors (first one doubles as `error` for simple clients). */
export function invalid(errors: string[]) {
  return NextResponse.json({ error: errors[0] ?? "Invalid request", errors }, { status: 400 });
}

/** Converts an unexpected error into a JSON response without leaking internals. */
export function errorResponse(err: unknown) {
  const { status, error } = toApiError(err);
  return NextResponse.json({ error }, { status });
}
