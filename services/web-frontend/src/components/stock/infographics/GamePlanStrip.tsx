import { Box, Fact, Prose, type SlideData } from './parts'
import { accent, bad, tint, warn } from './theme'
import { iconFor } from './icons'
import { nightAt, planSteps } from './teaching'
import type { Specs } from './spec'

const STAGE = { now: ['Now', accent], watch: ['Watch', warn], exit: ['Exit', bad] } as const
const STEP_COLOR = [accent, warn, bad] as const

/** Three comic panels (what to do today, what would change the plan, when to drop it), then the same plan as three numbered sentences with the night's real prices. */
export function GamePlanStrip({ spec, data }: { spec: Specs['summary']; data: SlideData }) {
  const steps = planSteps(nightAt(data.history, data.date))
  return (
    <div className="space-y-3">
      <ol className="grid gap-3 @2xl:grid-cols-3">
        {spec.panels.map((p) => {
          const Icon = iconFor(p.icon)
          const [name, color] = STAGE[p.stage]
          return (
            <li key={p.stage} className="min-w-0">
              <Box title={name} color={color}>
                <Icon className="my-2 h-10 w-10" style={{ color }} aria-hidden="true" />
                <p className="leading-snug"><Prose text={p.caption} data={data} /></p>
                <Fact k={p.value_ref} data={data} />
              </Box>
            </li>
          )
        })}
      </ol>
      {steps && (
        <ol aria-label="The plan in numbers" className="grid gap-3 @2xl:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.n} className="min-w-0 rounded-xl p-3" style={{ background: tint(STEP_COLOR[i]!, 10), borderTop: `4px solid ${STEP_COLOR[i]}` }}>
              <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: STEP_COLOR[i] }}>{s.n} · {s.title}</div>
              <p className="mt-1 leading-snug">{s.text}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
