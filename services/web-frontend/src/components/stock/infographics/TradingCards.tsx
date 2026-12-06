import { Badge, Fact, Prose, type SlideData } from './parts'
import { accent, line, tint, warn } from './theme'
import type { Specs } from './spec'
import { muted } from '../../today/format'

/** One collectible card per figure that matters. */
export function TradingCards({ spec, data }: { spec: Specs['figures']; data: SlideData }) {
  return (
    <ul className="grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-3">
      {spec.cards.map((c) => (
        <li key={c.figure_key} className="min-w-0 rounded-2xl p-3" style={{ border: `2px solid ${line}`, background: tint(accent, 4) }}>
          <div className="flex items-center gap-2">
            <span className="text-3xl" aria-hidden="true">{c.emoji}</span>
            <span className="font-bold leading-tight">{c.plain_name}</span>
          </div>
          <Fact k={c.figure_key} data={data} />
          <p className="mt-2 text-sm leading-snug"><Prose text={c.one_liner} data={data} /></p>
          <p className="mt-1 text-sm leading-snug" style={muted}>Here: <Prose text={c.why_here} data={data} /></p>
          <p className="mt-2 text-sm leading-snug">
            <Badge color={warn}>Professor&apos;s analogy</Badge> <Prose text={c.analogy} data={data} />
          </p>
        </li>
      ))}
    </ul>
  )
}
