/**
 * checklist.ts
 * Checklists live in the task description as Markdown task-list lines
 * (`- [ ] todo`, `- [x] done`), exactly like in Obsidian – so they survive the
 * vault sync without a separate column. This module parses them and applies
 * single-item edits (check, add, remove, rename) to the body text.
 * No DB/Next imports so it can be unit-tested directly.
 *
 * Rules:
 * - bullets `-`, `*`, `+` and ordered `1.`/`1)` count, any indentation
 * - `[x]` and `[X]` are checked, `[ ]` is open; other markers (`[-]`, `[/]`) are not items
 * - lines inside fenced code blocks (``` or ~~~) are ignored
 * - line endings (\n or \r\n) are preserved
 */

export const MAX_CHECKLIST_TEXT = 500;

export interface ChecklistItem {
  /** 0-based position among the checklist items of the body. */
  index:   number;
  /** 0-based line number in the body. */
  line:    number;
  checked: boolean;
  text:    string;
}

export interface ChecklistProgress {
  done:  number;
  total: number;
}

const ITEM_RE  = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\](?:\s+(.*))?)$/;
const FENCE_RE = /^\s*(```|~~~)/;

function splitLines(body: string): { lines: string[]; eol: string } {
  return { lines: body.split(/\r?\n/), eol: body.includes("\r\n") ? "\r\n" : "\n" };
}

/** All checklist items of a body, in document order. */
export function parseChecklist(body: string): ChecklistItem[] {
  if (!body) return [];
  const items: ChecklistItem[] = [];
  let fence: string | null = null;
  body.split(/\r?\n/).forEach((raw, line) => {
    const f = raw.match(FENCE_RE);
    if (f) {
      if (fence === null) fence = f[1];
      else if (fence === f[1]) fence = null;
      return;
    }
    if (fence !== null) return;
    const m = raw.match(ITEM_RE);
    if (!m) return;
    items.push({ index: items.length, line, checked: m[2] !== " ", text: (m[4] ?? "").trim() });
  });
  return items;
}

/** Done/total of the body's checklist, or null if it has none. */
export function checklistProgress(body: string): ChecklistProgress | null {
  const items = parseChecklist(body);
  if (!items.length) return null;
  return { done: items.filter(i => i.checked).length, total: items.length };
}

/**
 * Body without checklist lines, for short previews (board cards) where the
 * raw `- [ ]` markup would only add noise – progress is shown separately.
 */
export function bodyWithoutChecklist(body: string): string {
  const skip = new Set(parseChecklist(body).map(i => i.line));
  if (!skip.size) return body;
  return body.split(/\r?\n/).filter((_, i) => !skip.has(i)).join("\n").trim();
}

// ─── Edits ────────────────────────────────────────────────────

/**
 * One edit of a single item. Edits that address an existing item carry its
 * current `text` as a guard: if the body changed meanwhile (another user, the
 * Obsidian sync) and the item at `index` is a different one, the edit fails
 * with "conflict" instead of touching the wrong line.
 */
export type ChecklistOp =
  | { op: "toggle"; index: number; text: string; checked: boolean }
  | { op: "add";    text: string }
  | { op: "remove"; index: number; text: string }
  | { op: "rename"; index: number; text: string; newText: string };

/** What the activity log records for an edit (field + old/new item text). */
export interface ChecklistChange {
  field: "checklist.check" | "checklist.uncheck" | "checklist.add" | "checklist.remove" | "checklist.rename";
  from:  string | null;
  to:    string | null;
}

export type ChecklistResult =
  | { ok: true; body: string; change: ChecklistChange | null }
  | { ok: false; reason: "conflict" };

/** Applies `op` to `body`. `change` is null when nothing changed (e.g. already checked). */
export function applyChecklistOp(body: string, op: ChecklistOp): ChecklistResult {
  const { lines, eol } = splitLines(body);
  const items = parseChecklist(body);

  if (op.op === "add") {
    const newLine = `- [ ] ${op.text}`;
    const last = items[items.length - 1];
    if (last) {
      // Directly below the last item, with its indentation/bullet style.
      const m = lines[last.line].match(ITEM_RE)!;
      const prefix = m[1].replace(/\d{1,9}([.)])/, (_, d) => `${countOrdered(lines, last.line) + 1}${d}`);
      lines.splice(last.line + 1, 0, `${prefix} ] ${op.text}`);
    } else if (body.trim() === "") {
      return { ok: true, body: newLine, change: { field: "checklist.add", from: null, to: op.text } };
    } else {
      while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
      lines.push("", newLine);
    }
    return { ok: true, body: lines.join(eol), change: { field: "checklist.add", from: null, to: op.text } };
  }

  const item = items[op.index];
  if (!item || item.text !== op.text.trim()) return { ok: false, reason: "conflict" };
  const m = lines[item.line].match(ITEM_RE)!;

  switch (op.op) {
    case "toggle": {
      if (item.checked === op.checked) return { ok: true, body, change: null };
      lines[item.line] = `${m[1]}${op.checked ? "x" : " "}${m[3]}`;
      return {
        ok: true,
        body: lines.join(eol),
        change: { field: op.checked ? "checklist.check" : "checklist.uncheck", from: null, to: item.text },
      };
    }
    case "remove":
      lines.splice(item.line, 1);
      return { ok: true, body: lines.join(eol), change: { field: "checklist.remove", from: item.text, to: null } };
    case "rename": {
      if (op.newText === item.text) return { ok: true, body, change: null };
      lines[item.line] = `${m[1]}${m[2]}] ${op.newText}`;
      return { ok: true, body: lines.join(eol), change: { field: "checklist.rename", from: item.text, to: op.newText } };
    }
  }
}

/** Number of the ordered item on `line` (for continuing `1.`/`2.` lists). */
function countOrdered(lines: string[], line: number): number {
  const n = lines[line].match(/^\s*(\d{1,9})[.)]/);
  return n ? Number(n[1]) : 0;
}

// ─── Validation ───────────────────────────────────────────────

type Parsed = { ok: true; value: ChecklistOp } | { ok: false, errors: string[] };

function itemText(v: unknown, key: string, errors: string[]): string | undefined {
  if (typeof v !== "string" || !v.trim()) { errors.push(`${key} is required`); return undefined; }
  const t = v.replace(/\s+/g, " ").trim(); // one line: newlines would break the Markdown item
  if (t.length > MAX_CHECKLIST_TEXT) { errors.push(`${key} must be at most ${MAX_CHECKLIST_TEXT} characters`); return undefined; }
  return t;
}

/** Validates a request body for POST /api/tasks/[id]/checklist. */
export function parseChecklistOp(input: unknown): Parsed {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const b = input as Record<string, unknown>;
  const errors: string[] = [];
  const op = b.op;
  if (op !== "toggle" && op !== "add" && op !== "remove" && op !== "rename") {
    return { ok: false, errors: ["op must be one of: toggle, add, remove, rename"] };
  }
  if (op === "add") {
    const text = itemText(b.text, "text", errors);
    return errors.length ? { ok: false, errors } : { ok: true, value: { op, text: text! } };
  }

  const index = b.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0) errors.push("index must be a whole number ≥ 0");
  // The guard text is compared with the current item, so it is only trimmed.
  const text = typeof b.text === "string" ? b.text.trim() : (errors.push("text must be a string"), "");

  if (op === "toggle") {
    if (typeof b.checked !== "boolean") errors.push("checked must be true or false");
    return errors.length ? { ok: false, errors } : { ok: true, value: { op, index: index as number, text, checked: b.checked as boolean } };
  }
  if (op === "remove") {
    return errors.length ? { ok: false, errors } : { ok: true, value: { op, index: index as number, text } };
  }
  const newText = itemText(b.newText, "newText", errors);
  return errors.length ? { ok: false, errors } : { ok: true, value: { op, index: index as number, text, newText: newText! } };
}
