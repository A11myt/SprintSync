import { DUE_FILTERS, DUE_FILTER_LABELS, dueLabel, dueState, isDueFilter, type DueState } from "@/lib/due";

const STATE_CLASS: Record<DueState, string> = {
  overdue: "text-error border-error/40",
  today:   "text-orange border-orange/50",
  soon:    "text-warning border-warning/40",
  later:   "text-muted border-divider",
  done:    "text-dim border-divider line-through",
  none:    "",
};

/**
 * Due date chip for cards/rows. `today` is the viewer's local day; while it
 * is still unknown (first render) the plain date is shown without colour.
 */
export default function DueBadge({
  task, today, size = "xs",
}: {
  task: { due?: string | null; status?: string };
  today: string;
  size?: "xs" | "sm";
}) {
  if (!task.due) return null;
  const text = size === "xs" ? "text-[9px]" : "text-2xs";
  if (!today) {
    return <span className={`${text} text-muted whitespace-nowrap`}>{task.due.slice(5)}</span>;
  }
  const state = dueState(task, today);
  return (
    <span
      title={`Due ${task.due}`}
      data-testid="due-badge"
      data-due-state={state}
      className={`${text} leading-none px-1 py-[2px] rounded-[1px] border whitespace-nowrap ${STATE_CLASS[state]}`}
    >
      {state === "overdue" ? "⚠ " : ""}{dueLabel(task.due, today, task.status)}
    </span>
  );
}

/** "Due" dropdown for the board/backlog filter bars. */
export function DueFilterSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select
      value={isDueFilter(value) ? value : ""}
      onChange={e => onChange(e.target.value)}
      className="field-input py-1 text-2xs w-32"
      aria-label="Filter by due date"
    >
      <option value="">Any Due Date</option>
      {DUE_FILTERS.map(f => <option key={f} value={f}>{DUE_FILTER_LABELS[f]}</option>)}
    </select>
  );
}
