"use client";

import type { Burndown } from "@/lib/burndown";

const W = 480, H = 140, PAD_L = 28, PAD_R = 8, PAD_T = 8, PAD_B = 18;

/**
 * Small dependency-free SVG burndown: remaining story points (solid) vs. the
 * ideal line (dashed). Each day has a hover target with a native tooltip, and
 * a visually hidden table carries the same data for screen readers.
 */
export default function BurndownChart({ burndown }: { burndown: Burndown }) {
  const { days } = burndown;
  const max = Math.max(1, burndown.committed, ...days.map(d => d.scope ?? 0));
  const n   = days.length;
  const x   = (i: number) => PAD_L + (n === 1 ? 0 : (i / (n - 1)) * (W - PAD_L - PAD_R));
  const y   = (v: number) => PAD_T + (1 - v / max) * (H - PAD_T - PAD_B);
  const stepX = n > 1 ? (W - PAD_L - PAD_R) / (n - 1) : W - PAD_L - PAD_R;

  const measured = days.map((d, i) => ({ ...d, i })).filter(d => d.remaining !== null);
  const actual   = measured.map(d => `${x(d.i)},${y(d.remaining!)}`).join(" ");
  const ideal    = days.map((d, i) => `${x(i)},${y(d.ideal)}`).join(" ");
  const last     = measured[measured.length - 1];
  const labelEvery = Math.max(1, Math.ceil(n / 7));
  // First, last and every n-th date – skipping those that would crowd the last label.
  const showLabel  = (i: number) =>
    i === 0 || i === n - 1 || (i % labelEvery === 0 && (n - 1 - i) * stepX >= 40);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3 text-2xs text-muted">
        <span className="flex items-center gap-1">
          <svg width="14" height="4" aria-hidden><line x1="0" y1="2" x2="14" y2="2" className="stroke-primary" strokeWidth="2" /></svg>
          Remaining pts
        </span>
        <span className="flex items-center gap-1">
          <svg width="14" height="4" aria-hidden><line x1="0" y1="2" x2="14" y2="2" className="stroke-muted" strokeWidth="1" strokeDasharray="3 2" /></svg>
          Ideal
        </span>
        {burndown.approximate && (
          <span className="text-muted" title="The activity log started after this sprint began; earlier days use today's state.">
            · approximate
          </span>
        )}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img"
           aria-label={`Burndown: ${last?.remaining ?? burndown.committed} of ${burndown.committed} points remaining`}>
        {/* Recessive axes: baseline + top value */}
        <line x1={PAD_L} y1={y(0)} x2={W - PAD_R} y2={y(0)} className="stroke-outline" strokeWidth="1" />
        <text x={PAD_L - 4} y={y(max) + 3} textAnchor="end" className="fill-muted text-[8px]">{max}</text>
        <text x={PAD_L - 4} y={y(0) + 3} textAnchor="end" className="fill-muted text-[8px]">0</text>
        {days.map((d, i) => showLabel(i) && (
          <text key={d.date} x={x(i)} y={H - 4} textAnchor={i === n - 1 && n > 1 ? "end" : "middle"}
                className="fill-muted text-[8px]">
            {d.date.slice(5)}
          </text>
        ))}

        <polyline points={ideal} fill="none" className="stroke-muted" strokeWidth="1" strokeDasharray="3 2" />
        {measured.length > 0 && (
          <polyline points={actual} fill="none" className="stroke-primary" strokeWidth="2"
                    strokeLinejoin="round" strokeLinecap="round" />
        )}
        {last && (
          <>
            <circle cx={x(last.i)} cy={y(last.remaining!)} r="4" className="fill-primary stroke-surface" strokeWidth="2" />
            <text x={x(last.i)} y={y(last.remaining!) - 7} textAnchor="middle" className="fill-ink text-[9px]">
              {last.remaining}
            </text>
          </>
        )}

        {/* Hover targets (wider than the marks) */}
        {days.map((d, i) => (
          <rect key={d.date} x={x(i) - stepX / 2} y={0} width={stepX} height={H} fill="transparent">
            <title>
              {d.remaining === null
                ? `${d.date}: ideal ${d.ideal} pts`
                : `${d.date}: ${d.remaining} pts open (${d.remainingTasks} tasks) · scope ${d.scope} pts · ideal ${d.ideal}`}
            </title>
          </rect>
        ))}
      </svg>

      <table className="sr-only">
        <caption>Burndown per day</caption>
        <thead><tr><th>Date</th><th>Open points</th><th>Open tasks</th><th>Scope</th><th>Ideal</th></tr></thead>
        <tbody>
          {days.map(d => (
            <tr key={d.date}>
              <td>{d.date}</td><td>{d.remaining ?? "–"}</td><td>{d.remainingTasks ?? "–"}</td>
              <td>{d.scope ?? "–"}</td><td>{d.ideal}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
