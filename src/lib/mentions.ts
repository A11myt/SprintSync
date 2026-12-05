/**
 * mentions.ts
 * Pure helpers for @mentions in comments (no DB/Next imports).
 *
 * Usernames may contain spaces and punctuation (see credentials.ts), so a
 * mention is not parsed with a generic "@word" pattern. Instead the text is
 * matched against the list of known usernames: `@` + username, where the `@`
 * does not follow a word character (no e-mail addresses) and the username is
 * not directly followed by another name character. The longest username wins
 * ("@anna maria" beats "@anna"). Matching is case-insensitive, but an exact
 * case match is preferred if two usernames only differ in case.
 */

export interface MentionSegment {
  text:     string;
  /** Set when this segment is a mention: the canonical username. */
  mention?: string;
}

/** Characters that may continue a name – "@ann" must not match inside "@anna". */
const NAME_CHAR = /[\p{L}\p{N}_-]/u;

function isBoundaryBefore(text: string, at: number): boolean {
  if (at === 0) return true;
  const prev = text[at - 1];
  return !NAME_CHAR.test(prev) && prev !== "@" && prev !== ".";
}

function isBoundaryAfter(text: string, end: number): boolean {
  if (end >= text.length) return true;
  const next = text[end];
  if (NAME_CHAR.test(next)) return false;
  // "@anna." at the end of a sentence is a mention, "@anna.dev" is not.
  if (next === "." && end + 1 < text.length && NAME_CHAR.test(text[end + 1])) return false;
  return true;
}

/** The username mentioned at `text[at]` (which must be "@"), or null. */
function mentionAt(text: string, at: number, sorted: string[]): string | null {
  if (text[at] !== "@" || !isBoundaryBefore(text, at)) return null;
  const rest = text.slice(at + 1);
  const lower = rest.toLowerCase();
  let fallback: string | null = null;
  let fallbackLen = -1;
  for (const user of sorted) {
    if (user.length < fallbackLen) break; // sorted longest first
    if (!lower.startsWith(user.toLowerCase())) continue;
    if (!isBoundaryAfter(text, at + 1 + user.length)) continue;
    if (rest.startsWith(user)) return user;           // exact case wins
    if (fallback === null) { fallback = user; fallbackLen = user.length; }
  }
  return fallback;
}

function sortUsers(users: readonly string[]): string[] {
  return [...new Set(users.filter(u => u.length > 0))].sort((a, b) => b.length - a.length);
}

/** Splits `text` into plain and mention segments (for rendering). */
export function splitMentions(text: string, users: readonly string[]): MentionSegment[] {
  const sorted = sortUsers(users);
  const segments: MentionSegment[] = [];
  let plainStart = 0;
  let i = text.indexOf("@");
  while (i !== -1) {
    const user = sorted.length > 0 ? mentionAt(text, i, sorted) : null;
    if (user) {
      if (i > plainStart) segments.push({ text: text.slice(plainStart, i) });
      const end = i + 1 + user.length;
      segments.push({ text: text.slice(i, end), mention: user });
      plainStart = end;
      i = text.indexOf("@", end);
    } else {
      i = text.indexOf("@", i + 1);
    }
  }
  if (plainStart < text.length) segments.push({ text: text.slice(plainStart) });
  return segments;
}

/** Distinct usernames mentioned in `text`, in order of first appearance. */
export function findMentions(text: string, users: readonly string[]): string[] {
  const found = splitMentions(text, users).flatMap(s => (s.mention ? [s.mention] : []));
  return [...new Set(found)];
}

// ─── Autocomplete ─────────────────────────────────────────────

export interface MentionQuery {
  /** Index of the "@" that starts the mention being typed. */
  start: number;
  /** What has been typed after the "@" (up to the caret). */
  query: string;
}

/**
 * The mention currently being typed at `caret`, or null. The query may not
 * contain line breaks and is limited to 64 characters (USERNAME_MAX_LENGTH).
 */
export function mentionQueryAt(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at === -1 || !isBoundaryBefore(text, at)) return null;
  const query = before.slice(at + 1);
  if (query.length > 64 || /[\n\r]/.test(query)) return null;
  return { start: at, query };
}

/** Usernames matching `query` (prefix matches first), at most `limit`. */
export function suggestMentions(
  query: string,
  users: readonly string[],
  exclude?: string,
  limit = 5,
): string[] {
  const q = query.toLowerCase();
  const candidates = [...new Set(users)].filter(u => u && u !== exclude);
  const prefix = candidates.filter(u => u.toLowerCase().startsWith(q));
  // Once a space is typed, only prefix matches make sense ("@anna m").
  const inner = q.includes(" ")
    ? []
    : candidates.filter(u => !u.toLowerCase().startsWith(q) && u.toLowerCase().includes(q));
  return [...prefix.sort(), ...inner.sort()].slice(0, limit);
}

/** Replaces the typed mention with "@username " and returns the new text and caret. */
export function applyMention(
  text: string,
  caret: number,
  mention: MentionQuery,
  username: string,
): { text: string; caret: number } {
  const insert = `@${username} `;
  const after = text.slice(caret).replace(/^ /, "");
  return {
    text:  text.slice(0, mention.start) + insert + after,
    caret: mention.start + insert.length,
  };
}
