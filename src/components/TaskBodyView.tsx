"use client";

import { useMemo, useState } from "react";
import { parseChecklist, type ChecklistItem, type ChecklistOp } from "@/lib/checklist";

type Block =
  | { kind: "text"; key: string; text: string }
  | { kind: "item"; key: string; item: ChecklistItem };

/** Splits the body into text blocks and checklist items (in document order). */
function toBlocks(body: string): Block[] {
  const items = parseChecklist(body);
  const byLine = new Map(items.map(i => [i.line, i]));
  const blocks: Block[] = [];
  let text: string[] = [];
  const flush = (line: number) => {
    const t = text.join("\n");
    if (t.trim()) blocks.push({ kind: "text", key: `t${line}`, text: t.replace(/^\n+|\n+$/g, "") });
    text = [];
  };
  body.split(/\r?\n/).forEach((line, i) => {
    const item = byLine.get(i);
    if (item) { flush(i); blocks.push({ kind: "item", key: `i${item.index}`, item }); }
    else text.push(line);
  });
  flush(-1);
  return blocks;
}

/**
 * Read view of a task description: plain text as before, Markdown task-list
 * lines (`- [ ]`) as an interactive checklist with progress. Every change is
 * one `onOp` call (POST /api/tasks/[id]/checklist); the parent updates `body`.
 */
export default function TaskBodyView({
  body,
  onOp,
}: {
  body: string;
  onOp: (op: ChecklistOp) => Promise<boolean>;
}) {
  const blocks = useMemo(() => toBlocks(body), [body]);
  const items  = useMemo(() => blocks.flatMap(b => (b.kind === "item" ? [b.item] : [])), [blocks]);
  const done   = items.filter(i => i.checked).length;

  const [busy, setBusy]         = useState(false);
  const [newText, setNewText]   = useState("");
  const [editing, setEditing]   = useState<number | null>(null);
  const [editText, setEditText] = useState("");

  const run = async (op: ChecklistOp) => {
    if (busy) return false;
    setBusy(true);
    const ok = await onOp(op);
    setBusy(false);
    return ok;
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newText.trim()) return;
    if (await run({ op: "add", text: newText })) setNewText("");
  };

  const saveRename = async (item: ChecklistItem) => {
    const t = editText.trim();
    if (!t || t === item.text) { setEditing(null); return; }
    if (await run({ op: "rename", index: item.index, text: item.text, newText: t })) setEditing(null);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {items.length > 0 && (
        <div className="flex items-center gap-2" data-testid="checklist-progress">
          <span className="label text-dim">Checklist {done}/{items.length}</span>
          <div className="flex-1 h-1 bg-overlay rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all ${done === items.length ? "bg-success" : "bg-primary"}`}
              style={{ width: `${(done / items.length) * 100}%` }}
            />
          </div>
        </div>
      )}

      {blocks.length > 0 && (
        <div className="field-input font-mono text-xs leading-relaxed min-h-[60px] flex flex-col gap-0.5">
          {blocks.map(b => b.kind === "text" ? (
            <div key={b.key} className="whitespace-pre-wrap">{b.text}</div>
          ) : (
            <div key={b.key} className="group flex items-start gap-2 py-0.5">
              <input
                type="checkbox"
                checked={b.item.checked}
                disabled={busy}
                onChange={e => run({ op: "toggle", index: b.item.index, text: b.item.text, checked: e.target.checked })}
                aria-label={b.item.text || "(empty item)"}
                className="mt-[3px] cursor-pointer shrink-0 accent-primary"
              />
              {editing === b.item.index ? (
                <input
                  autoFocus
                  value={editText}
                  onChange={e => setEditText(e.target.value)}
                  onBlur={() => saveRename(b.item)}
                  onKeyDown={e => {
                    if (e.key === "Enter") { e.preventDefault(); saveRename(b.item); }
                    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setEditing(null); }
                  }}
                  maxLength={500}
                  className="flex-1 bg-transparent border-0 border-b border-outline outline-none text-xs font-mono p-0"
                />
              ) : (
                <span
                  onDoubleClick={() => { setEditing(b.item.index); setEditText(b.item.text); }}
                  className={`flex-1 whitespace-pre-wrap break-words ${b.item.checked ? "line-through text-muted" : ""}`}
                >
                  {b.item.text || <span className="text-dim italic">(empty)</span>}
                </span>
              )}
              {editing !== b.item.index && (
                <span className="flex gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    title="Rename item"
                    onClick={() => { setEditing(b.item.index); setEditText(b.item.text); }}
                    className="text-dim hover:text-ink bg-transparent border-0 p-0 cursor-pointer text-[10px]"
                  >✎</button>
                  <button
                    type="button"
                    title="Remove item"
                    disabled={busy}
                    onClick={() => run({ op: "remove", index: b.item.index, text: b.item.text })}
                    className="text-dim hover:text-error bg-transparent border-0 p-0 cursor-pointer text-[10px]"
                  >✕</button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <form onSubmit={add} className="flex items-center gap-2">
        <input
          value={newText}
          onChange={e => setNewText(e.target.value)}
          maxLength={500}
          placeholder={items.length ? "+ Add item" : "+ Add checklist item"}
          aria-label="New checklist item"
          className="field-input flex-1 py-1 text-xs"
        />
        {newText.trim() && (
          <button type="submit" disabled={busy} className="btn-ghost py-1 text-xs">Add</button>
        )}
      </form>
    </div>
  );
}

/** Small "☑ 2/5" badge for board cards and backlog rows. */
export function ChecklistBadge({ progress }: { progress: { done: number; total: number } | null }) {
  if (!progress) return null;
  const complete = progress.done === progress.total;
  return (
    <span
      title={`Checklist: ${progress.done} of ${progress.total} done`}
      className={`text-[9px] leading-none px-1 py-[2px] rounded-[1px] border border-divider bg-overlay
                  ${complete ? "text-success" : "text-muted"}`}
    >
      ☑ {progress.done}/{progress.total}
    </span>
  );
}
