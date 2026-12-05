import { scale, viz } from '../stock/charts'
import { muted } from '../today/format'

/** A portfolio (solid) against SPY (dashed grey), both indexed to 100 on its first day. */
export function MiniVersus({ series, width = 220, height = 54 }: { series: { date: string; portfolio: number; spy: number | null }[]; width?: number; height?: number }) {
  if (series.length < 2) return <div className="text-xs" style={muted}>A line appears after a second night.</div>
  const vals = series.flatMap((s) => [s.portfolio, ...(s.spy === null ? [] : [s.spy])])
  const lo = Math.min(...vals, 100)
  const hi = Math.max(...vals, 100)
  const x = scale(0, series.length - 1, 2, width - 4)
  const y = scale(lo - 0.2, hi + 0.2, height - 3, 3)
  const path = (pick: (s: (typeof series)[number]) => number | null) =>
    series.map((s, i) => ({ i, v: pick(s) })).filter((p): p is { i: number; v: number } => p.v !== null).map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const last = series[series.length - 1]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-label={`Portfolio ${last.portfolio.toFixed(1)} against SPY ${last.spy?.toFixed(1) ?? 'unknown'}, both from 100`}>
      <line x1={2} x2={width - 4} y1={y(100)} y2={y(100)} stroke={viz.grid} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <path d={path((s) => s.spy)} fill="none" stroke="#8a94a6" strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      <path d={path((s) => s.portfolio)} fill="none" stroke={viz.s1} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
