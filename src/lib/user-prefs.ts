/**
 * Personal UI preferences stored on the account (pure, no DB/Next imports;
 * see __tests__/user-prefs.test.ts): start page after login and theme.
 * Both are nullable in the DB: `null` = default (dashboard / whatever this
 * browser has in localStorage), so existing users see no change.
 */

export const THEMES = ["dark", "light"] as const;
export type Theme = (typeof THEMES)[number];

/** Start page key → path. Same order as the select on /account. */
export const START_PAGES = {
  dashboard: "/",
  board:     "/board",
  backlog:   "/backlog",
  calendar:  "/calendar",
} as const;
export type StartPage = keyof typeof START_PAGES;
export const START_PAGE_KEYS = Object.keys(START_PAGES) as StartPage[];

export const START_PAGE_LABELS: Record<StartPage, string> = {
  dashboard: "Dashboard",
  board:     "Board",
  backlog:   "Backlog",
  calendar:  "Calendar",
};

export function isTheme(v: unknown): v is Theme {
  return typeof v === "string" && (THEMES as readonly string[]).includes(v);
}

export function isStartPage(v: unknown): v is StartPage {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(START_PAGES, v);
}

export type PrefCheck<T> = { ok: true; value: T | null } | { ok: false; error: string };

/** PATCH value for `theme`: a known theme or `null` (= this device decides). */
export function parseTheme(input: unknown): PrefCheck<Theme> {
  if (input === null || isTheme(input)) return { ok: true, value: input };
  return { ok: false, error: `theme must be one of ${THEMES.join(", ")} or null` };
}

/** PATCH value for `startPage`: a known key or `null` (= dashboard). */
export function parseStartPage(input: unknown): PrefCheck<StartPage> {
  if (input === null || isStartPage(input)) return { ok: true, value: input };
  return { ok: false, error: `startPage must be one of ${START_PAGE_KEYS.join(", ")} or null` };
}

/** Stored value → theme; unknown/old values count as "not set". */
export function storedTheme(v: unknown): Theme | null {
  return isTheme(v) ? v : null;
}

/** Stored value → start page key; unknown/old values count as "not set". */
export function storedStartPage(v: unknown): StartPage | null {
  return isStartPage(v) ? v : null;
}

/** Where to send the user after login or when the app is opened at "/". */
export function startPath(stored: unknown): string {
  const key = storedStartPage(stored);
  return key ? START_PAGES[key] : "/";
}

/**
 * Whether a request for "/" is someone *opening* the app (bookmark, typed
 * URL, home-screen icon) rather than navigating to the dashboard inside it.
 * Only the former is redirected to the personal start page, so the sidebar's
 * "Dashboard" link and the `g` shortcut keep working.
 *
 * - `rsc` header present → client-side navigation/prefetch inside the app.
 * - `referer` from the same host → link/reload from within the app.
 */
export function isAppEntry(headers: { rsc?: string | null; referer?: string | null; host?: string | null }): boolean {
  if (headers.rsc) return false;
  if (!headers.referer) return true;
  try {
    return new URL(headers.referer).host !== headers.host;
  } catch {
    return true;
  }
}
