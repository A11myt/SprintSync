// Pure tag helpers for the board/backlog tag filter (no DB/Next imports).

/** Tags are compared case-insensitively and ignoring surrounding whitespace. */
export function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}

/**
 * All distinct tags used by the given tasks, for the filter dropdown.
 * Deduplicated case-insensitively (first spelling wins), empty tags dropped,
 * sorted alphabetically.
 */
export function collectTags(tasks: ReadonlyArray<{ tags?: readonly string[] | null }>): string[] {
  const byKey = new Map<string, string>();
  for (const task of tasks) {
    for (const raw of task.tags ?? []) {
      const key = normalizeTag(raw);
      if (key && !byKey.has(key)) byKey.set(key, raw.trim());
    }
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** True if no tag filter is set or the task carries the tag. */
export function matchesTag(task: { tags?: readonly string[] | null }, tag: string): boolean {
  const key = normalizeTag(tag);
  if (!key) return true;
  return (task.tags ?? []).some(t => normalizeTag(t) === key);
}

/**
 * Parses the free-text tag field of the task form ("ui, #bug  backend")
 * into a tag list: split on commas/whitespace, leading "#" stripped,
 * empty entries dropped, case-insensitive duplicates removed (first wins).
 */
export function parseTagInput(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of input.split(/[,\s]+/)) {
    const tag = part.replace(/^#+/, "").trim();
    const key = normalizeTag(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/** Inverse of parseTagInput for pre-filling the form field. */
export function formatTagInput(tags: readonly string[] | null | undefined): string {
  return (tags ?? []).join(", ");
}

/**
 * Splits a task's tags for compact display (board cards, backlog rows):
 * the first `max` tags are shown as chips, the rest is summarised as "+N".
 * Empty/whitespace-only tags are skipped.
 */
export function splitVisibleTags(
  tags: readonly string[] | null | undefined,
  max: number,
): { shown: string[]; hidden: number } {
  const clean = (tags ?? []).map(t => t.trim()).filter(Boolean);
  const limit = Math.max(0, Math.floor(max));
  return { shown: clean.slice(0, limit), hidden: Math.max(0, clean.length - limit) };
}
