import { Analogy, Box, Badge, Prose, type SlideData } from './parts'
import { accent, bad, good, ink, line, soft, tint, warn } from './theme'
import { FACT_LABEL, formatFact, ladderLayout, previousDate, resolveFact } from './layout'
import type { FactKey, Specs } from './spec'

const COLOR: Partial<Record<FactKey, string>> = { price: accent, trigger_price: warn, walk_away: bad, ma50: soft, ma200: soft }
const LIGHT = { green: [good, 'Go: act today'], amber: [warn, 'Wait: not yet'], red: [bad, 'Step out'] } as const
const H = 220

/** The price and its levels as rungs, with a traffic light for the timing. */
export function PriceLadder({ spec, data }: { spec: Specs['timing']; data: SlideData }) {
  const prev = previousDate(data.history, data.date)
  const levels = spec.levels.flatMap((key) => {
    const value = resolveFact(key, data.history, data.date)
    return value === null ? [] : [{ key, value }]
  })
  const rungs = ladderLayout(levels, H)
  const price = rungs.find((r) => r.key === 'price')
  const [color, say] = LIGHT[spec.light]
  return (
    <div className="space-y-3">
      <svg viewBox={`0 0 430 ${H}`} className="mx-auto block w-full max-w-xl" role="img" aria-label={spec.alt}>
        <rect x="4" y="8" width="40" height={H - 16} rx="20" fill={tint(soft, 14)} />
        {([bad, warn, good] as const).map((c, i) => (
          <circle key={c} cx="24" cy={50 + i * 60} r="14" fill={c} opacity={c === color ? 1 : 0.18} />
        ))}
        <line x1="70" y1="8" x2="70" y2={H - 8} stroke={line} strokeWidth="3" />
        {rungs.map((r) => {
          const was = prev ? resolveFact(r.key, data.history, prev) : null
          return (
            <g key={r.key}>
              <line x1="70" y1={r.y} x2="200" y2={r.y} stroke={COLOR[r.key]} strokeWidth={r.key === 'price' ? 4 : 2} strokeDasharray={r.key.startsWith('ma') ? '5 4' : undefined} />
              <text x="208" y={r.y + 4} fontSize="12" fill={ink}>
                <tspan fontWeight="700">{formatFact(r.key, r.value)}</tspan> {FACT_LABEL[r.key]}
                {was !== null && was.toFixed(2) !== r.value.toFixed(2) && <tspan fill={soft} opacity="0.6"> (was {formatFact(r.key, was)})</tspan>}
              </text>
            </g>
          )
        })}
        {price && spec.arrow !== 'none' && (
          <path d={spec.arrow === 'up' ? `M135 ${price.y - 6} v-22 m-7 8 l7 -8 l7 8` : `M135 ${price.y + 6} v22 m-7 -8 l7 8 l7 -8`} fill="none" stroke={warn} strokeWidth="3" strokeLinecap="round" />
        )}
      </svg>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Badge color={color}>{say}</Badge>
        {rungs.length > 0 && <Badge color={good}>numbers from the data</Badge>}
      </div>
      <p className="leading-relaxed"><Prose text={spec.caption} data={data} /></p>
      <div className="grid gap-3 @2xl:grid-cols-2">
        <Analogy><Prose text={spec.analogy} data={data} /></Analogy>
        <Box title="What has to happen">
          <p className="mt-1 leading-snug"><Prose text={spec.must_happen} data={data} /></p>
        </Box>
      </div>
    </div>
  )
}
