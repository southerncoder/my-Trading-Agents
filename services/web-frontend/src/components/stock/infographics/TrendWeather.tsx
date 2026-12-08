import { Badge, Box, Prose, type SlideData } from './parts'
import { accent, bad, good, soft, warn } from './theme'
import { formatFact, resolveFact, sparkPath } from './layout'
import { FORECAST_MEANING, NIGHT_LEGEND, nightKind, type NightKind } from './teaching'
import type { Specs } from './spec'
import { muted } from '../../today/format'

const WEATHER = { sunny: ['☀️', 'Sunny'], partly_cloudy: ['⛅', 'Partly cloudy'], cloudy: ['☁️', 'Cloudy'], stormy: ['⛈️', 'Stormy'], foggy: ['🌫️', 'Foggy'] } as const
const NIGHT_COLOR: Record<NightKind, string> = { buy: good, watch: warn, exit: bad, hold: soft }

/** A weather report for the stock's story, with the price line behind it and one dot per night coloured by that night's call. */
export function TrendWeather({ spec, data }: { spec: Specs['trend']; data: SlideData }) {
  const upTo = data.history.filter((h) => h.date <= data.date)
  const now = upTo[upTo.length - 1]
  const spark = sparkPath(upTo.map((h) => h.price), 320, 70, { ma50: now?.ma50, ma200: now?.ma200, trigger_price: now?.trigger_price, walk_away: now?.walk_away })
  const colors = { ma50: soft, ma200: soft, trigger_price: warn, walk_away: bad } as Record<string, string>
  const change = resolveFact('price_change_pct', data.history, data.date)
  const [icon, name] = WEATHER[spec.forecast]
  const kinds = upTo.map((h) => nightKind(h.label))
  const present = (Object.keys(NIGHT_LEGEND) as NightKind[]).filter((k) => kinds.includes(k))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <span className="text-6xl" aria-hidden="true">{icon}</span>
        <div>
          <div className="text-2xl font-bold">{name}</div>
          <div className="text-sm leading-snug">{FORECAST_MEANING[spec.forecast]}</div>
          <div className="text-sm" style={muted}>
            {formatFact('nights_tracked', upTo.length)}
            {change !== null && <>, price {formatFact('price_change_pct', change)}</>} <Badge color={good}>from the data</Badge>
          </div>
        </div>
      </div>
      {upTo.length > 1 && (
        <>
          <svg viewBox="-4 -4 328 78" className="block w-full max-w-xl" role="img" aria-label={spec.alt}>
            {Object.entries(spark.refs).map(([k, y]) => (
              <line key={k} x1="0" x2="320" y1={y} y2={y} stroke={colors[k]} strokeDasharray="4 4" opacity="0.7" />
            ))}
            <path d={spark.path} fill="none" stroke={accent} strokeWidth="2.5" strokeLinejoin="round" />
            {spark.dots.map((d, i) => (
              <circle key={upTo[i]!.date} cx={d.x} cy={d.y} r="3.2" fill={NIGHT_COLOR[kinds[i]!]} stroke="currentColor" strokeWidth="0.8">
                <title>{`${upTo[i]!.date}: ${upTo[i]!.label}`}</title>
              </circle>
            ))}
          </svg>
          <ul aria-label="What the dots mean" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {present.map((k) => (
              <li key={k} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: NIGHT_COLOR[k] }} />
                {NIGHT_LEGEND[k]}
              </li>
            ))}
          </ul>
        </>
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
