import { Analogy, Badge, Box, Prose, type SlideData } from './parts'
import { accent, bad, good, ink, line, tint } from './theme'
import { seesawTilt } from './layout'
import type { Specs } from './spec'

const VERDICT = {
  cheap_can_get_cheaper: 'Cheap can get cheaper',
  wait_for_proof: 'Wait for proof',
  strength_can_continue: 'Strength can continue',
  take_profits: 'Take some profit',
  fair_price: 'About a fair price',
} as const

/** A seesaw weighing the tempting thought against what the call does. */
export function MythReality({ spec, data }: { spec: Specs['buy_low']; data: SlideData }) {
  return (
    <div className="space-y-3">
      <svg viewBox="0 0 360 110" className="mx-auto block w-full max-w-md" role="img" aria-label={spec.alt}>
        <path d="M180 62 L156 102 H204 Z" fill={tint(ink, 25)} />
        <g className="transition-transform duration-700 motion-reduce:transition-none" style={{ transform: `rotate(${seesawTilt(spec.verdict)}deg)`, transformOrigin: '180px 62px' }}>
          <rect x="40" y="58" width="280" height="8" rx="4" fill={line} />
          <rect x="44" y="24" width="64" height="34" rx="8" fill={tint(bad, 30)} />
          <text x="76" y="46" fontSize="14" textAnchor="middle" fill={ink}>Myth</text>
          <rect x="252" y="24" width="64" height="34" rx="8" fill={tint(good, 35)} />
          <text x="284" y="46" fontSize="14" textAnchor="middle" fill={ink}>Reality</text>
        </g>
      </svg>
      <div className="text-center"><Badge color={accent}>{VERDICT[spec.verdict]}</Badge></div>
      <div className="grid gap-3 @2xl:grid-cols-2">
        <Box title="The tempting myth" color={bad}><p className="mt-1 leading-snug">&ldquo;<Prose text={spec.myth} data={data} />&rdquo;</p></Box>
        <Box title="What the call does instead" color={good}><p className="mt-1 leading-snug"><Prose text={spec.reality} data={data} /></p></Box>
      </div>
      <Analogy><Prose text={spec.analogy} data={data} /></Analogy>
    </div>
  )
}
