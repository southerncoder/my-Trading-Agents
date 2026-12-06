import { Box, type SlideData } from './parts'
import { accent, bad, good, ink, line, tint } from './theme'
import type { Specs } from './spec'

const LOCKERS = [['conservative', 'Careful'], ['balanced', 'Balanced'], ['growth', 'Growth'], ['speculative', 'Long shot'], ['none', 'None yet']] as const

/** Five school lockers; the open one is where this idea belongs. */
export function PortfolioLockers({ spec }: { spec: Specs['portfolio']; data: SlideData }) {
  return (
    <div className="space-y-3">
      <svg viewBox="0 0 360 130" className="mx-auto block w-full max-w-xl" role="img" aria-label={spec.alt}>
        {LOCKERS.map(([id, name], i) => {
          const open = id === spec.locker
          const x = 6 + i * 71
          return (
            <g key={id} opacity={open ? 1 : 0.55}>
              <rect x={x} y="8" width="64" height="92" rx="6" fill={open ? tint(accent, 28) : tint(ink, 8)} stroke={open ? accent : line} strokeWidth={open ? 3 : 1.5} />
              {open ? (
                <path d={`M${x} 8 L${x - 4} 18 V108 L${x} 100 Z`} fill={accent} />
              ) : (
                <>
                  <path d={`M${x + 16} 20 h32 M${x + 16} 28 h32`} stroke={line} strokeWidth="3" />
                  <circle cx={x + 52} cy="56" r="4" fill={ink} />
                </>
              )}
              {open && <text x={x + 32} y="62" fontSize="26" textAnchor="middle" aria-hidden="true">🎒</text>}
              <text x={x + 32} y="122" fontSize="12" textAnchor="middle" fill={ink} fontWeight={open ? 700 : 400}>{name}</text>
            </g>
          )
        })}
      </svg>
      <p className="leading-relaxed">{spec.reason}</p>
      <div className="grid gap-3 @2xl:grid-cols-2">
        <Box title="Who it suits" color={good}><p className="mt-1 leading-snug">{spec.who_its_for}</p></Box>
        <Box title="Not for" color={bad}><p className="mt-1 leading-snug">{spec.not_for}</p></Box>
      </div>
    </div>
  )
}
