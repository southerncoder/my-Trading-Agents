/**
 * The slide specs the Professor's illustrator saves on a night. Mirrors
 * services/trading-agents/src/agents/educational/infographics/spec.ts. The model chooses the words;
 * every number is filled in here from the night's data. A malformed slide is dropped, not the set.
 */
import { z } from 'zod'
import type { SectionId } from '../professorSections'

export const FACT_KEYS = [
  'price', 'trigger_price', 'walk_away', 'ma50', 'ma200', 'atr', 'atr_pct', 'confidence',
  'downside_pct', 'trigger_gap_pct', 'price_change_pct', 'nights_tracked',
] as const
export type FactKey = (typeof FACT_KEYS)[number]

const fact = z.enum(FACT_KEYS)
const quiz = z.object({ question: z.string(), choices: z.array(z.string()).length(3), answer_index: z.number().int().min(0).max(2), why: z.string() })
const story = z.object({
  panels: z.array(z.object({
    who: z.enum(['ivy', 'cal', 'professor']),
    scene: z.string(),
    // The picture is composed from these two; nights saved before them were drawn from the scene text.
    action: z.enum(['reach', 'push', 'run', 'wait', 'point', 'turn_away']).optional().catch(undefined),
    object: z.enum(['door_closed', 'door_open', 'box_falling', 'box_grounded', 'knife', 'flag', 'clock', 'target', 'wall', 'ladder', 'wave', 'stoplight_red', 'stoplight_green', 'bus']).optional().catch(undefined),
    bubble: z.string(),
    proof: fact.nullable().catch(null),
  })).length(3),
  predict: quiz,
})
// A story that does not parse is dropped; the slide keeps its infographic.
const common = { headline: z.string(), takeaway: z.string(), alt: z.string(), terms: z.array(z.object({ term: z.string(), plain: z.string() })).optional().catch([]), owl_pose: z.enum(['stand', 'point', 'lean', 'hold']).optional().catch(undefined), owl_prop: z.enum(['stopwatch', 'ruler', 'magnifying_glass', 'pointer', 'umbrella', 'key', 'none']).optional().catch(undefined), art_prompt: z.string().optional().catch(''), quiz, story: story.optional().catch(undefined) }
const icon = z.string()

type Locker = 'conservative' | 'moderate' | 'aggressive' | 'none'
// The lockers use the risk dial's three names; nights saved before that said balanced, growth or speculative.
const LOCKER_ALIASES = { balanced: 'moderate', growth: 'aggressive', speculative: 'none' } as const

const schemas = {
  summary: z.object({
    ...common,
    mood: z.enum(['calm', 'cautious', 'excited', 'worried']).catch('calm'),
    panels: z.array(z.object({ stage: z.enum(['now', 'watch', 'exit']), icon, caption: z.string(), value_ref: fact.nullable().catch(null) })),
  }),
  timing: z.object({
    ...common,
    caption: z.string(),
    analogy: z.string(),
    must_happen: z.string(),
    levels: z.array(fact),
    light: z.enum(['green', 'amber', 'red']).catch('amber'),
    arrow: z.enum(['up', 'down', 'none']).catch('none'),
  }),
  figures: z.object({
    ...common,
    cards: z.array(z.object({ figure_key: fact, plain_name: z.string(), one_liner: z.string(), why_here: z.string(), analogy: z.string(), emoji: z.string() })),
  }),
  buy_low: z.object({
    ...common,
    myth: z.string(),
    reality: z.string(),
    analogy: z.string(),
    verdict: z.enum(['cheap_can_get_cheaper', 'wait_for_proof', 'strength_can_continue', 'take_profits', 'fair_price']).catch('fair_price'),
  }),
  risk: z.object({
    ...common,
    level: z.enum(['conservative', 'moderate', 'aggressive']).catch('moderate'),
    score: z.number().catch(3),
    reasons: z.array(z.object({ icon, text: z.string() })),
    sleep_test: z.string(),
  }),
  portfolio: z.object({
    ...common,
    locker: z.enum(['conservative', 'moderate', 'aggressive', 'none', 'balanced', 'growth', 'speculative']).catch('none')
      .transform((l): Locker => LOCKER_ALIASES[l as keyof typeof LOCKER_ALIASES] ?? (l as Locker)),
    reason: z.string(),
    who_its_for: z.string(),
    not_for: z.string(),
  }),
  trend: z.object({
    ...common,
    forecast: z.enum(['sunny', 'partly_cloudy', 'cloudy', 'stormy', 'foggy']).catch('foggy'),
    callouts: z.array(z.object({ note_index: z.number(), caption: z.string() })),
  }),
} satisfies Record<SectionId, z.ZodType>

export type Specs = { [K in SectionId]: z.infer<(typeof schemas)[K]> }
export type Quiz = z.infer<typeof quiz>
export type Story = z.infer<typeof story>
export interface Infographics {
  model: string
  prompt_version: string
  sections: Partial<Specs>
}

const envelope = z.object({
  schema_version: z.literal(1),
  prompt_version: z.string().catch(''),
  model: z.string().catch(''),
  sections: z.record(z.string(), z.unknown()),
})

/** The saved specs, or null when there is nothing drawable (older nights, another schema version). */
export function parseInfographics(raw: unknown): Infographics | null {
  const outer = envelope.safeParse(raw)
  if (!outer.success) return null
  const sections: Record<string, unknown> = {}
  for (const [id, schema] of Object.entries(schemas)) {
    const r = schema.safeParse(outer.data.sections[id])
    if (r.success) sections[id] = r.data
  }
  if (!Object.keys(sections).length) return null
  return { model: outer.data.model, prompt_version: outer.data.prompt_version, sections: sections as Partial<Specs> }
}
