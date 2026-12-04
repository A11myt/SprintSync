/**
 * Pure helpers for generating human-readable IDs.
 * Kept free of DB/Next imports so they can be unit-tested.
 */

export function slugify(str: string): string {
  return str
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9\-äöüß]/g, "")
    .replace(/--+/g, "-")
    .slice(0, 50);
}

/**
 * Next sprint ID in the `sprint-NN` scheme, based on the highest existing
 * number (not the count, which collides once IDs have gaps, e.g. after
 * syncing sprints from Obsidian).
 */
export function nextSprintId(existingIds: string[]): string {
  const max = existingIds.reduce((acc, id) => {
    const m = /^sprint-(\d+)$/.exec(id);
    return m ? Math.max(acc, Number(m[1])) : acc;
  }, 0);
  return `sprint-${String(max + 1).padStart(2, "0")}`;
}

/** Slug used as the base of an epic ID ("epic" if the title has no usable characters). */
export function epicIdBase(title: string): string {
  return slugify(title).replace(/^-+|-+$/g, "") || "epic";
}

/**
 * Epic ID derived from the title. Falls back to "epic" when the title has
 * no slug-able characters (e.g. only emoji) and appends -2, -3, … when the
 * slug is already taken.
 */
export function uniqueEpicId(title: string, existingIds: Iterable<string>): string {
  const taken = new Set(existingIds);
  const base  = epicIdBase(title);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
