import { Badge, Box, Prose, type SlideData } from './parts'
import { accent, bad, good, soft, warn } from './theme'
import { formatFact, resolveFact, sparkPath } from './layout'
import type { Specs } from './spec'
import { muted } from '../../today/format'

const WEATHER = { sunny: ['☀️', 'Sunny'], partly_cloudy: ['⛅', 'Partly cloudy'], cloudy: ['☁️', 'Cloudy'], stormy: ['⛈️', 'Stormy'], foggy: ['🌫️', 'Foggy'] } as const

/** A weather report for the stock's story, with the price line behind it. */
export function TrendWeather({ spec, data }: { spec: Specs['trend']; data: SlideData }) {
  const upTo = data.history.filter((h) => h.date <= data.date)
  const now = upTo[upTo.length - 1]
  const spark = sparkPath(upTo.map((h) => h.price), 320, 70, { ma50: now?.ma50, ma200: now?.ma200, trigger_price: now?.trigger_price, walk_away: now?.walk_away })
  const colors = { ma50: soft, ma200: soft, trigger_price: warn, walk_away: bad } as Record<string, string>
  const change = resolveFact('price_change_pct', data.history, data.date)
  const [icon, name] = WEATHER[spec.forecast]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <span className="text-6xl" aria-hidden="true">{icon}</span>
        <div>
          <div className="text-2xl font-bold">{name}</div>
          <div className="text-sm" style={muted}>
            {formatFact('nights_tracked', upTo.length)}
            {change !== null && <>, price {formatFact('price_change_pct', change)}</>} <Badge color={good}>from the data</Badge>
          </div>
        </div>
      </div>
      {upTo.length > 1 && (
        <svg viewBox="-4 -4 328 78" className="block w-full max-w-xl" role="img" aria-label={spec.alt}>
          {Object.entries(spark.refs).map(([k, y]) => (
            <line key={k} x1="0" x2="320" y1={y} y2={y} stroke={colors[k]} strokeDasharray="4 4" opacity="0.7" />
          ))}
          <path d={spark.path} fill="none" stroke={accent} strokeWidth="2.5" strokeLinejoin="round" />
        </svg>
      )}
      <ol className="grid gap-3 @2xl:grid-cols-2">
        {spec.callouts.filter((c) => c.note_index < data.notes.length).map((c) => (
          <li key={c.note_index} className="min-w-0">
            <Box title={`Note ${c.note_index + 1}`}><p className="mt-1 text-sm leading-snug"><Prose text={c.caption} data={data} /></p></Box>
          </li>
        ))}
      </ol>
    </div>
  )
}
