import { planningHint, OVER_COMMIT_RATIO, UNDER_COMMIT_RATIO, type PlanningLevel, type Velocity } from "@/lib/velocity";

const PLANNING_COLOR: Record<PlanningLevel, string> = {
  over:    "text-orange",
  ok:      "text-success",
  under:   "text-muted",
  unknown: "text-muted",
};

const PLANNING_NOTE: Record<PlanningLevel, string> = {
  over:    "more than the team usually completes",
  ok:      "in line with recent sprints",
  under:   "room for more",
  unknown: "",
};

/** "Planned X pts · Ø Y pts (last N sprints) · note", coloured by planning level. */
export default function PlanningHintLine({
  planned,
  velocity,
  className = "",
}: {
  planned:   number;
  velocity:  Velocity;
  className?: string;
}) {
  const hint = planningHint(planned, velocity);
  return (
    <div
      className={`${PLANNING_COLOR[hint.level]} ${className}`}
      title={`Flagged above ${Math.round(OVER_COMMIT_RATIO * 100)}% or below ${Math.round(UNDER_COMMIT_RATIO * 100)}% of the average completed points.`}
    >
      {hint.text}
      {PLANNING_NOTE[hint.level] && <span className="text-dim"> · {PLANNING_NOTE[hint.level]}</span>}
    </div>
  );
}
