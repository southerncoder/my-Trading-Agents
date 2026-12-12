import { Box, Badge, Prose, type SlideData } from './parts'
import { bad, good, ink, soft, warn } from './theme'
import { gaugeAngle, previousDate, resolveFact } from './layout'
import { iconFor } from './icons'
import type { Specs } from './spec'
import { muted } from '../../today/format'

const arc = (from: number, to: number) => {
  const p = (deg: number) => {
    const r = ((deg - 90) * Math.PI) / 180
    return `${(180 + 120 * Math.cos(r)).toFixed(1)} ${(140 + 120 * Math.sin(r)).toFixed(1)}`
  }
  return `M${p(from)} A120 120 0 0 1 ${p(to)}`
}

/** A dial from calm to wild, the reasons behind it, and the walk-away floor. */
export function RiskGauge({ spec, data }: { spec: Specs['risk']; data: SlideData }) {
  const angle = gaugeAngle(spec.level, spec.score)
  const prev = previousDate(data.history, data.date)
  const floor = resolveFact('downside_pct', data.history, data.date)
  const was = prev ? resolveFact('downside_pct', data.history, prev) : null
  return (
    <div className="space-y-3">
      <svg viewBox="0 0 360 170" className="mx-auto block w-full max-w-md" role="img" aria-label={spec.alt}>
        <path d={arc(-90, -30)} fill="none" stroke={good} strokeWidth="26" />
        <path d={arc(-30, 30)} fill="none" stroke={warn} strokeWidth="26" />
        <path d={arc(30, 90)} fill="none" stroke={bad} strokeWidth="26" />
        <g className="transition-transform duration-700 motion-reduce:transition-none" style={{ transform: `rotate(${angle}deg)`, transformOrigin: '180px 140px' }}>
          <line x1="180" y1="140" x2="180" y2="40" stroke={ink} strokeWidth="5" strokeLinecap="round" />
        </g>
        <circle cx="180" cy="140" r="9" fill={ink} />
        <text x="45" y="165" fontSize="13" textAnchor="middle" fill={soft}>Calm</text>
        <text x="315" y="165" fontSize="13" textAnchor="middle" fill={soft}>Wild</text>
      </svg>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Badge color={spec.level === 'conservative' ? good : spec.level === 'moderate' ? warn : bad}>{spec.level}</Badge>
        {floor !== null && (
          <span className="text-sm">
            Walk-away is <strong className="tabular-nums">{Math.abs(floor).toFixed(1)}%</strong> {floor <= 0 ? 'below' : 'above'} the price{' '}
            <Badge color={good}>from the data</Badge>
            {was !== null && was.toFixed(1) !== floor.toFixed(1) && <span style={muted}> (last night {Math.abs(was).toFixed(1)}%)</span>}
          </span>
        )}
      </div>
      <ul className="grid gap-3 @2xl:grid-cols-3">
        {spec.reasons.map((r) => {
          const Icon = iconFor(r.icon)
          return (
            <li key={r.text} className="min-w-0">
              <Box>
                <Icon className="mb-1 h-6 w-6" aria-hidden="true" />
                <p className="text-sm leading-snug"><Prose text={r.text} data={data} /></p>
              </Box>
            </li>
          )
        })}
      </ul>
      <Box title="Sleep test"><p className="mt-1 leading-snug"><Prose text={spec.sleep_test} data={data} /></p></Box>
    </div>
  )
}
