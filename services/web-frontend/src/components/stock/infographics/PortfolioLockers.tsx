import { Box, Prose, type SlideData } from './parts'
import { LOCKER_IDS, LOCKER_RULE, LOCKER_TEXT } from './teaching'
import { accent, bad, good, ink, line, tint } from './theme'
import type { Specs } from './spec'

const LOCKERS = [['conservative', 'Careful'], ['moderate', 'Steady'], ['aggressive', 'Bold'], ['none', 'None yet']] as const

/** Four school lockers; the open one is where this idea belongs. */
export function PortfolioLockers({ spec, data }: { spec: Specs['portfolio']; data: SlideData }) {
  const x = (i: number) => 28 + i * 101
  return (
    <div className="space-y-3">
      <svg viewBox="0 0 420 130" className="mx-auto block w-full max-w-xl" role="img" aria-label={spec.alt}>
        {LOCKERS.map(([id, name], i) => {
          const open = id === spec.locker
          const x0 = x(i)
          return (
            <g key={id} opacity={open ? 1 : 0.55}>
              <rect x={x0} y="8" width="64" height="92" rx="6" fill={open ? tint(accent, 28) : tint(ink, 8)} stroke={open ? accent : line} strokeWidth={open ? 3 : 1.5} />
              {open ? (
                <path d={`M${x0} 8 L${x0 - 4} 18 V108 L${x0} 100 Z`} fill={accent} />
              ) : (
                <>
                  <path d={`M${x0 + 16} 20 h32 M${x0 + 16} 28 h32`} stroke={line} strokeWidth="3" />
                  <circle cx={x0 + 52} cy="56" r="4" fill={ink} />
                </>
              )}
              {open && <text x={x0 + 32} y="62" fontSize="26" textAnchor="middle" aria-hidden="true">🎒</text>}
              <text x={x0 + 32} y="122" fontSize="12" textAnchor="middle" fill={ink} fontWeight={open ? 700 : 400}>{name}</text>
            </g>
          )
        })}
      </svg>
      <ul className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
        {LOCKER_IDS.map((id) => (
          <li key={id} className="min-w-0 rounded-lg p-2 text-xs leading-snug" style={{ border: `1px solid ${id === spec.locker ? accent : line}`, opacity: id === spec.locker ? 1 : 0.7 }}>
            <strong>{LOCKER_TEXT[id].label}</strong>: {LOCKER_TEXT[id].holds.join(' ')}
          </li>
        ))}
      </ul>
      <Box title={LOCKER_RULE.title} color={bad}><p className="mt-1 leading-snug">{LOCKER_RULE.what}</p></Box>
      <p className="leading-relaxed"><Prose text={spec.reason} data={data} /></p>
      <div className="grid gap-3 @2xl:grid-cols-2">
        <Box title="Who it suits" color={good}><p className="mt-1 leading-snug"><Prose text={spec.who_its_for} data={data} /></p></Box>
        <Box title="Not for" color={bad}><p className="mt-1 leading-snug"><Prose text={spec.not_for} data={data} /></p></Box>
      </div>
    </div>
  )
}
