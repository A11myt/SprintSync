"use client";

import { normalizeTag, splitVisibleTags } from "@/lib/tags";

/**
 * Compact tag chips for board cards and backlog rows. Shows the first `max`
 * tags, the rest as "+N" (full list in the tooltip). With `onSelect`, a click
 * on a chip sets the tag filter (the active one is highlighted).
 */
export default function TagChips({
  tags,
  max = 3,
  activeTag = "",
  onSelect,
}: {
  tags: readonly string[] | null | undefined;
  max?: number;
  activeTag?: string;
  onSelect?: (tag: string) => void;
}) {
  const { shown, hidden } = splitVisibleTags(tags, max);
  if (shown.length === 0 && hidden === 0) return null;
  const active = normalizeTag(activeTag);

  return (
    <span className="inline-flex items-center gap-1 flex-wrap min-w-0">
      {shown.map(tag => {
        const isActive = active !== "" && normalizeTag(tag) === active;
        const cls = [
          "text-[9px] leading-none px-1 py-[2px] rounded-[1px] border truncate max-w-[90px]",
          isActive
            ? "text-primary border-primary/60 bg-accent"
            : "text-muted border-divider bg-overlay",
        ].join(" ");
        return onSelect ? (
          <button
            key={tag}
            type="button"
            draggable={false}
            onClick={e => { e.stopPropagation(); onSelect(isActive ? "" : tag); }}
            title={isActive ? `Remove filter #${tag}` : `Filter by #${tag}`}
            className={`${cls} cursor-pointer hover:text-primary hover:border-primary/60 font-[inherit]`}
          >
            #{tag}
          </button>
        ) : (
          <span key={tag} className={cls}>#{tag}</span>
        );
      })}
      {hidden > 0 && (
        <span
          className="text-[9px] text-dim leading-none"
          title={(tags ?? []).map(t => `#${t.trim()}`).filter(t => t !== "#").join(" ")}
        >
          +{hidden}
        </span>
      )}
    </span>
  );
}
