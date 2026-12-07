/**
 * api-errors.ts
 * Maps errors thrown inside API routes to an HTTP status and a client-safe
 * message. Pure (no Prisma/Next imports) so it can be unit-tested; Prisma
 * errors are recognised by their `code` property.
 */

export interface ApiError {
  status: number;
  error:  string;
}

/** Prisma error codes we translate into client errors. */
const PRISMA_CODES: Record<string, ApiError> = {
  P2025: { status: 404, error: "Not found" },                       // record to update/delete not found
  P2003: { status: 400, error: "Referenced record does not exist" },  // foreign key violation, e.g. unknown epic/sprint
  P2002: { status: 409, error: "Already exists" },                  // unique constraint
  P2034: { status: 409, error: "Conflicting change – please try again" }, // serialization failure
};

export function toApiError(err: unknown): ApiError {
  // Body was not valid JSON (thrown by req.json()).
  if (err instanceof SyntaxError) return { status: 400, error: "Invalid JSON" };

  const code = typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
  if (typeof code === "string" && PRISMA_CODES[code]) return PRISMA_CODES[code];

  // Unknown error: log details server-side, never leak internals to clients.
  console.error(err);
  return { status: 500, error: "Internal server error" };
}
