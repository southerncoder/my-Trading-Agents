import { muted } from '../../today/format'
import { whatIf } from './whatIf'
import { accent, bad, good, line, tint } from './theme'
import type { SlideData } from './parts'

const money = (n: number) => `$${n.toFixed(2)}`
const pct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`

function Side({ name, color, rule, result, tone }: { name: string; color: string; rule: string; result: string; tone: string }) {
  return (
    <div className="min-w-0 rounded-xl p-3" style={{ border: `1px solid ${line}`, borderTop: `4px solid ${color}` }}>
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color }}>{name}</div>
      <p className="mt-1 text-sm leading-snug">{rule}</p>
      <div className="mt-2 text-2xl font-bold tabular-nums" style={{ color: tone }}>{result}</div>
    </div>
  )
}

/** The student owls' paper replay over the nights tracked so far; nothing when there is no trigger to replay. */
export function WhatIfBoard({ data }: { data: SlideData }) {
  const r = whatIf(data.history, data.date)
  if (!r) return null
  const word = r.direction === 'rise' ? 'rises to' : 'falls to'
  return (
    <section aria-label="Ivy versus Cal" className="space-y-2 rounded-2xl p-3" style={{ background: tint(accent, 6) }}>
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: accent }}>Ivy vs Cal: the paper replay</div>
      <div className="grid gap-3 @lg:grid-cols-2">
        <Side
          name="Impatient Ivy" color={bad} rule={`Bought on the first night, at ${money(r.ivy.price)}, and held.`}
          result={pct(r.ivy.changePct)} tone={r.ivy.changePct >= 0 ? good : bad}
        />
        <Side
          name="Cautious Cal" color={good}
          rule={r.cal ? `Waited until the price ${word} ${money(r.trigger)}, then bought on ${r.cal.date} at ${money(r.cal.price)}.` : `Waiting until the price ${word} ${money(r.trigger)}. It has not yet.`}
          result={r.cal ? pct(r.cal.changePct) : 'Still waiting'} tone={r.cal ? (r.cal.changePct >= 0 ? good : bad) : 'currentColor'}
        />
      </div>
      <p className="text-xs" style={muted}>
        {r.nights} nights, {r.from} to {r.to}. A tiny sample on paper, so a result either way proves nothing; it shows how each rule behaves. Not advice.
      </p>
    </section>
  )
}
