"use client";

import type { Velocity } from "@/lib/velocity";

// Wide viewBox: the chart spans the full page width, so text stays near its nominal size.
const W = 900, H = 150, PAD_L = 32, PAD_R = 8, PAD_T = 16, PAD_B = 20;
/** Only the most recent sprints are drawn; the average already looks at the last few. */
export const VELOCITY_CHART_MAX = 8;

/**
 * Dependency-free SVG velocity chart: per closed sprint a light bar for the
 * committed points and a solid bar for the completed points, plus a dashed
 * line for the rolling average. Native tooltips per sprint, and a visually
 * hidden table with the same data for screen readers.
 */
export default function VelocityChart({ velocity }: { velocity: Velocity }) {
  const entries = velocity.entries.slice(-VELOCITY_CHART_MAX);
  const n = entries.length;
  if (n === 0) return null;

  const max    = Math.max(1, ...entries.map(e => Math.max(e.committed, e.completed)), velocity.average ?? 0);
  const slot   = (W - PAD_L - PAD_R) / n;
  const barW   = Math.min(40, slot * 0.5);
  const y      = (v: number) => PAD_T + (1 - v / max) * (H - PAD_T - PAD_B);
  const cx     = (i: number) => PAD_L + slot * (i + 0.5);
  const label  = (title: string) => (title.length > 18 ? `${title.slice(0, 17)}…` : title);
  const avgY   = velocity.average !== null ? y(velocity.average) : null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3 text-2xs text-muted">
        <span className="flex items-center gap-1">
          <svg width="10" height="8" aria-hidden><rect width="10" height="8" className="fill-primary" /></svg>
          Completed pts
        </span>
        <span className="flex items-center gap-1">
          <svg width="10" height="8" aria-hidden><rect width="10" height="8" className="fill-outline" /></svg>
          Committed
        </span>
        {velocity.average !== null && (
          <span className="flex items-center gap-1">
            <svg width="14" height="4" aria-hidden><line x1="0" y1="2" x2="14" y2="2" className="stroke-muted" strokeWidth="1" strokeDasharray="3 2" /></svg>
            Ø last {velocity.basedOn}
          </span>
        )}
      </div>

      {/* Below ~560px the labels would shrink to illegible sizes; scroll sideways instead. */}
      <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px] h-auto" role="img"
           aria-label={`Velocity: average ${velocity.average ?? 0} points over the last ${velocity.basedOn} sprints`}>
        <line x1={PAD_L} y1={y(0)} x2={W - PAD_R} y2={y(0)} className="stroke-outline" strokeWidth="1" />
        <text x={PAD_L - 4} y={y(max) + 3} textAnchor="end" className="fill-muted text-[10px]">{max}</text>
        <text x={PAD_L - 4} y={y(0) + 3} textAnchor="end" className="fill-muted text-[10px]">0</text>

        {entries.map((e, i) => {
          const x = cx(i) - barW / 2;
          return (
            <g key={e.sprintId}>
              <rect x={x} y={y(e.committed)} width={barW} height={y(0) - y(e.committed)} className="fill-outline" />
              <rect x={x + barW * 0.2} y={y(e.completed)} width={barW * 0.6} height={y(0) - y(e.completed)}
                    className="fill-primary" />
              <text x={cx(i)} y={y(Math.max(e.completed, e.committed)) - 3} textAnchor="middle" className="fill-ink text-[10px]">
                {e.completed}
              </text>
              <text x={cx(i)} y={H - 4} textAnchor="middle" className="fill-muted text-[10px]">{label(e.title)}</text>
              <rect x={cx(i) - slot / 2} y={0} width={slot} height={H} fill="transparent">
                <title>{`${e.title} (ended ${e.endDate}): ${e.completed} of ${e.committed} committed pts completed`}</title>
              </rect>
            </g>
          );
        })}

        {avgY !== null && (
          <>
            <line x1={PAD_L} y1={avgY} x2={W - PAD_R} y2={avgY} className="stroke-muted" strokeWidth="1"
                  strokeDasharray="3 2" pointerEvents="none" />
            <text x={W - PAD_R} y={avgY - 3} textAnchor="end" className="fill-muted text-[10px]" pointerEvents="none">
              Ø {velocity.average}
            </text>
          </>
        )}
      </svg>
      </div>

      <table className="sr-only">
        <caption>Velocity per closed sprint</caption>
        <thead><tr><th>Sprint</th><th>End</th><th>Committed</th><th>Completed</th></tr></thead>
        <tbody>
          {entries.map(e => (
            <tr key={e.sprintId}><td>{e.title}</td><td>{e.endDate}</td><td>{e.committed}</td><td>{e.completed}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
