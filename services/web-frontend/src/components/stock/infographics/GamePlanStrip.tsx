import { Box, Fact, Prose, type SlideData } from './parts'
import { accent, bad, warn } from './theme'
import { iconFor } from './icons'
import type { Specs } from './spec'

const STAGE = { now: ['Now', accent], watch: ['Watch', warn], exit: ['Exit', bad] } as const

/** Three comic panels: what to do today, what would change the plan, when to drop it. */
export function GamePlanStrip({ spec, data }: { spec: Specs['summary']; data: SlideData }) {
  return (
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
  )
}
