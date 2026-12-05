import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import type { Results } from '../../services/portfolio'
import { niceTicks, scale, useWidth, viz } from '../stock/charts'
import { fmtPct } from '../today/format'
import { muted } from '../viz'
import { useCursorTip } from '../viz/cursorTip'
import { CursorTip } from '../viz/tipBox'
import { useNames } from '../brandStore'
import { SOURCE_LABEL } from '../portfolio/helpers'
import { excessOf } from './excess'

type Pos = Results['positions'][number]

/**
 * One row per source, one dot per shadow position, placed by how far it beat (right) or lagged (left) SPY
 * over its own days. Filled: closed; ring: still open. Hover for the stock, click to open it.
 */
export function SourceDots({ positions }: { positions: Pos[] }) {
  const go = useNavigate()
  const names = useNames(positions.map((p) => p.ticker))
  const [box, W] = useWidth<HTMLDivElement>(300, 1100, 900)
  const tip = useCursorTip<Pos>()
  const hover = tip.state?.data ?? null
  const pts = positions.map((p) => ({ p, v: excessOf(p) })).filter((e): e is { p: Pos; v: number } => e.v !== null)
  if (!pts.length) return <p style={muted}>No positions to plot yet.</p>
  const sources = [...new Set(pts.map((e) => e.p.source))].sort()
  const L = Math.min(150, W * 0.28)
  const rowH = 46
  const H = sources.length * rowH + 34
  const lim = Math.max(2, Math.ceil(Math.max(...pts.map((e) => Math.abs(e.v)))))
  const x = scale(-lim, lim, L + 10, W - 14)
  const ticks = niceTicks(-lim, lim, 6).filter((t) => Math.abs(t) <= lim)
  return (
    <div ref={box} className="space-y-2">
      <div className="flex flex-wrap gap-x-4 text-sm">
        <span className="flex items-center gap-1.5"><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill={viz.s1} /></svg>closed</span>
        <span className="flex items-center gap-1.5"><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" fill="none" stroke={viz.s1} strokeWidth="2" /></svg>still open (at the last close)</span>
      </div>
      <div className="relative" data-tip-root>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${pts.length} shadow positions by source, return minus SPY`} onPointerLeave={tip.hide}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={6} y2={H - 24} stroke={t === 0 ? viz.ink : viz.grid} strokeOpacity={t === 0 ? 0.5 : 1} />
              <text x={x(t)} y={H - 8} fontSize="11" textAnchor="middle" fill={viz.muted}>{t > 0 ? `+${t}%` : `${t}%`}</text>
            </g>
          ))}
          {sources.map((s, i) => {
            const cy = i * rowH + 26
            const row = pts.filter((e) => e.p.source === s).sort((a, b) => a.v - b.v)
            return (
              <g key={s}>
                <text x={0} y={cy + 4} fontSize="13" fontWeight="600" fill="var(--color-text-primary, #0f172a)">{SOURCE_LABEL[s] ?? s}</text>
                <text x={0} y={cy + 18} fontSize="11" fill={viz.muted}>{row.length} positions</text>
                {row.map(({ p, v }, j) => {
                  // Nudge neighbours up and down so dots at nearly the same value stay visible.
                  const dy = row.slice(0, j).filter((o) => Math.abs(x(o.v) - x(v)) < 10).length % 3
                  const cyj = cy + (dy === 1 ? -9 : dy === 2 ? 9 : 0)
                  return (
                    <circle
                      key={`${p.ticker}-${j}`}
                      cx={x(Math.max(-lim, Math.min(lim, v)))}
                      cy={cyj}
                      r={hover === p ? 7.5 : 6}
                      fill={p.closed ? (v >= 0 ? viz.s1 : '#e34948') : 'var(--color-surface, #fff)'}
                      stroke={v >= 0 ? viz.s1 : '#e34948'}
                      strokeWidth="2"
                      className="cursor-pointer"
                      onPointerEnter={tip.show(p)}
                      onPointerMove={tip.show(p)}
                      onClick={() => go(`/stock/${p.ticker}`)}
                    >
                      <title>{`${p.ticker}${names[p.ticker] ? ` (${names[p.ticker]})` : ''}: ${fmtPct(p.returnPct)} against SPY ${fmtPct(p.spyReturnPct)} → ${fmtPct(v)}${p.closed ? '' : ', still open'}`}</title>
                    </circle>
                  )
                })}
              </g>
            )
          })}
          <text x={x(-lim)} y={12} fontSize="11" fill={viz.muted}>← lagged SPY</text>
          <text x={x(lim)} y={12} fontSize="11" textAnchor="end" fill={viz.muted}>beat SPY →</text>
        </svg>
        <CursorTip tip={tip.state}>
          {(hover) => (
          <div>
            <div className="font-semibold">{hover.ticker}{names[hover.ticker] ? ` · ${names[hover.ticker]}` : ''}</div>
            <div>{fmtPct(hover.returnPct)} vs SPY {fmtPct(hover.spyReturnPct)}{hover.closed ? ' · closed' : ' · still open'}</div>
          </div>
          )}
        </CursorTip>
      </div>
    </div>
  )
}

const LINE = ['var(--viz-1, #2a78d6)', 'var(--viz-2, #eb6834)', 'var(--viz-3, #1baf7a)', 'var(--viz-4, #eda100)']

/** Every portfolio and SPY indexed to 100 on the first day they share, on one chart. */
export function PortfolioLines({ series }: { series: { id: number; name: string; points: { date: string; portfolio: number; spy: number | null }[] }[] }) {
  const [box, W] = useWidth<HTMLDivElement>(300, 1100, 900)
  const tip = useCursorTip<number>()
  const shown = series.filter((s) => s.points.length > 0).slice(0, 4)
  if (!shown.length) return null
  const dates = [...new Set(shown.flatMap((s) => s.points.map((p) => p.date)))].sort()
  if (dates.length < 2) return <p style={muted}>A line appears after a second night.</p>
  // SPY from the portfolio that started first: its series covers every date and starts SPY at 100 on day one.
  const spySrc = [...shown].sort((a, b) => a.points[0].date.localeCompare(b.points[0].date) || b.points.length - a.points.length)[0].points
  const spy = spySrc.filter((p) => p.spy !== null).map((p) => ({ date: p.date, v: p.spy as number }))
  const H = 260
  const L = 44
  const vals = [...shown.flatMap((s) => s.points.map((p) => p.portfolio)), ...spy.map((p) => p.v), 100]
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pad = (hi - lo) * 0.1 || 0.5
  const x = scale(0, dates.length - 1, L, W - 70)
  const y = scale(lo - pad, hi + pad, H - 26, 10)
  const xi = (d: string) => x(dates.indexOf(d))
  const path = (pts: { date: string; v: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${xi(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const ticks = niceTicks(lo - pad, hi + pad, 4)
  // End labels, nudged apart so close values stay readable.
  const ends = [
    ...shown.map((s, i) => ({ key: `p${s.id}`, text: s.points[s.points.length - 1].portfolio.toFixed(1), y: y(s.points[s.points.length - 1].portfolio), color: 'var(--color-text-primary, #0f172a)', i })),
    ...(spy.length ? [{ key: 'spy', text: `SPY ${spy[spy.length - 1].v.toFixed(1)}`, y: y(spy[spy.length - 1].v), color: viz.muted, i: -1 }] : []),
  ].sort((a, b) => a.y - b.y)
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 13) ends[k].y = ends[k - 1].y + 13
  return (
    <div ref={box} className="relative space-y-2" data-tip-root>
      <div className="flex flex-wrap gap-x-4 text-sm">
        {shown.map((s, i) => (
          <span key={s.id} className="flex items-center gap-1.5"><svg width="20" height="6" aria-hidden="true"><line x1="0" y1="3" x2="20" y2="3" stroke={LINE[i]} strokeWidth="2.5" /></svg>{s.name}</span>
        ))}
        <span className="flex items-center gap-1.5"><svg width="20" height="6" aria-hidden="true"><line x1="0" y1="3" x2="20" y2="3" stroke="#8a94a6" strokeWidth="2" strokeDasharray="4 3" /></svg>SPY</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const px = ((e.clientX - r.left) / r.width) * W
          const i = Math.round(((px - L) / (W - 70 - L)) * (dates.length - 1))
          tip.show(Math.max(0, Math.min(dates.length - 1, i)))(e)
        }}
        onPointerLeave={tip.hide}
        role="img"
        aria-label={shown.map((s) => `${s.name} ${s.points[s.points.length - 1].portfolio.toFixed(1)}`).join(', ') + ', both from 100'}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - 70} y1={y(t)} y2={y(t)} stroke={t === 100 ? viz.ink : viz.grid} strokeOpacity={t === 100 ? 0.5 : 1} strokeDasharray={t === 100 ? '2 3' : undefined} />
            <text x={L - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill={viz.muted}>{t}</text>
          </g>
        ))}
        {spy.length > 1 && <path d={path(spy)} fill="none" stroke="#8a94a6" strokeWidth="2" strokeDasharray="5 4" />}
        {shown.map((s, i) => {
          const pts = s.points.map((p) => ({ date: p.date, v: p.portfolio }))
          const last = pts[pts.length - 1]
          return (
            <g key={s.id}>
              {pts.length > 1 ? <path d={path(pts)} fill="none" stroke={LINE[i]} strokeWidth="2.5" strokeLinejoin="round" /> : <circle cx={xi(last.date)} cy={y(last.v)} r="4" fill={LINE[i]} />}
            </g>
          )
        })}
        {ends.map((e) => (
          <text key={e.key} x={W - 64} y={e.y + 4} fontSize="11" fill={e.color}>{e.text}</text>
        ))}
        {tip.state && <line x1={x(tip.state.data)} x2={x(tip.state.data)} y1={10} y2={H - 26} stroke={viz.ink} strokeOpacity="0.4" />}
        <text x={L} y={H - 6} fontSize="11" fill={viz.muted}>{dates[0]}</text>
        <text x={W - 70} y={H - 6} fontSize="11" textAnchor="end" fill={viz.muted}>{dates[dates.length - 1]}</text>
      </svg>
      <CursorTip tip={tip.state} className="min-w-40 rounded-lg px-3 py-2 text-sm shadow-lg" style={{ background: viz.surface }}>
        {(i) => {
          const d = dates[i]
          const sp = spy.find((q) => q.date === d)
          return (
            <div>
              <div className="text-xs" style={{ color: viz.muted }}>{d}</div>
              {shown.map((s, k) => {
                const p = s.points.find((q) => q.date === d)
                return p ? (
                  <div key={s.id} className="flex items-center gap-2">
                    <span aria-hidden="true" className="inline-block h-0.5 w-4" style={{ background: LINE[k] }} />
                    <strong className="tabular-nums">{p.portfolio.toFixed(1)}</strong>
                    <span style={{ color: viz.muted }}>{s.name}</span>
                  </div>
                ) : null
              })}
              {sp && <div className="flex items-center gap-2"><span aria-hidden="true" className="inline-block h-0.5 w-4" style={{ background: '#8a94a6' }} /><strong className="tabular-nums">{sp.v.toFixed(1)}</strong><span style={{ color: viz.muted }}>SPY</span></div>}
            </div>
          )
        }}
      </CursorTip>
    </div>
  )
}

/** One pass condition of the forward test as a gauge with its threshold marked; "so far" until the test ends. */
export function Condition({ title, value, target, unit, met, done, detail }: { title: string; value: number | null; target: number; unit: string; met: boolean | null; done: boolean; detail: string }) {
  const Icon = met === null ? Clock : met ? CheckCircle2 : XCircle
  const color = met === null ? '#64748b' : met ? 'var(--tone-good, #0A8F80)' : '#b45309'
  const word = met === null ? 'not enough data yet' : met ? (done ? 'passed' : 'passing so far') : done ? 'failed' : 'behind so far'
  const lo = Math.min(target, value ?? target) - 5
  const hi = Math.max(target, value ?? target) + 5
  const pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`
  return (
    <div className="space-y-3 rounded-xl p-4" style={{ border: '1px solid var(--color-border, #e2e8f0)', borderLeft: `4px solid ${color}` }}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" style={{ color }} aria-hidden="true" />
        <div>
          <div className="font-semibold">{title}</div>
          <div className="text-sm font-semibold" style={{ color }}>{word}</div>
        </div>
        <div className="ml-auto text-2xl font-bold tabular-nums">{value === null ? '—' : `${value > 0 && unit === ' pts' ? '+' : ''}${value.toFixed(unit === '%' ? 0 : 2)}${unit}`}</div>
      </div>
      {value !== null && (
        <div className="relative h-3 rounded-full" style={{ background: 'var(--color-border, #e2e8f0)' }} role="img" aria-label={`${value.toFixed(2)}${unit} against a bar of ${target}${unit}`}>
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: pos(value), background: color, opacity: 0.85 }} />
          <div className="absolute -top-1 h-5 w-0.5" style={{ left: pos(target), background: 'var(--color-text-primary, #0f172a)' }} title={`bar: ${target}${unit}`} />
        </div>
      )}
      <div className="text-xs" style={muted}>{detail}</div>
    </div>
  )
}
