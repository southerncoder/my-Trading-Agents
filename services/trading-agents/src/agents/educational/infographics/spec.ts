/**
 * The contract for the Professor's slides. The model writes words and makes choices; it never writes
 * digits. The app draws each slide and fills the numbers from the ledger row.
 * Mirrored in services/web-frontend/src/components/stock/infographics/spec.ts.
 */
import { z } from 'zod';

export const SECTION_IDS = ['summary', 'timing', 'figures', 'buy_low', 'risk', 'portfolio', 'trend'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const FACT_KEYS = [
  'price', 'trigger_price', 'walk_away', 'ma50', 'ma200', 'atr', 'atr_pct', 'confidence',
  'downside_pct', 'trigger_gap_pct', 'price_change_pct', 'nights_tracked',
] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export const LEVEL_KEYS = ['price', 'trigger_price', 'walk_away', 'ma50', 'ma200'] as const;

export const ICON_NAMES = [
  'clock', 'eye', 'door', 'shield', 'scale', 'rocket', 'umbrella', 'piggy_bank', 'cap', 'trend_up', 'trend_down',
  'pause', 'flag', 'target', 'alert', 'briefcase', 'lock', 'sun', 'cloud', 'rain', 'bolt',
] as const;

export const RISK_LEVELS = ['conservative', 'moderate', 'aggressive'] as const;

/** The lockers use the same three names as the risk dial; nights saved before that said "balanced" and "growth". */
export const LOCKERS = [...RISK_LEVELS, 'none'] as const;
const LOCKER_ALIASES: Record<string, (typeof LOCKERS)[number]> = { balanced: 'moderate', growth: 'aggressive', speculative: 'none' };

/** What the owl professor does in the picture the software draws for a slide. */
export const OWL_POSES = ['stand', 'point', 'lean', 'hold'] as const;
export const OWL_PROPS = ['stopwatch', 'ruler', 'magnifying_glass', 'pointer', 'umbrella', 'key', 'none'] as const;

/** Where the right answer sits: spread over the three slots by the question, not always where a model puts it. */
export function placeAnswer<T extends { question: string; choices: string[]; answer_index: number }>(q: T): T {
  const slot = [...q.question].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 3;
  const right = q.choices[q.answer_index]!;
  const others = q.choices.filter((_, i) => i !== q.answer_index);
  others.splice(slot, 0, right);
  return { ...q, choices: others, answer_index: slot };
}

/**
 * Prose. A sentence that runs past its limit is cut with an ellipsis rather than losing the slide, except where a
 * cut-off sentence would mislead (a quiz answer, the one thing to remember, a speech bubble): those are `strict`,
 * so the length is a validation error and the model is asked to shorten the text (see validate.ts).
 */
// The same schemas are built strict and lenient: the lenient one is the fallback when the model cannot shorten the text.
const text = (max: number, strict: boolean) => {
  const base = z.string().trim().min(1);
  return strict
    ? base.max(max)
    : base.transform((s) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`));
};
const oneOf = <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.enum(values).catch(fallback as never);
/** A list that quietly loses the entries that do not fit, then keeps at most `max`. */
const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.array(z.unknown()).transform((a) => a.flatMap((v) => {
    const r = item.safeParse(v);
    return r.success ? [r.data as z.output<T>] : [];
  }).slice(0, max));

/** A finance word used on the slide and its plain meaning. */
const termOf = (strict: boolean) => z.object({ term: text(30, strict), plain: text(90, strict) });

/** Every slide's fields. */
const commonOf = (strict: boolean) => ({
  headline: text(60, strict),
  takeaway: text(90, strict),
  alt: text(200, strict),
  owl_pose: oneOf(OWL_POSES, 'stand'),
  owl_prop: oneOf(OWL_PROPS, 'none'),
  terms: listOf(termOf(strict), 4),
  quiz: z.object({
    question: text(120, strict),
    choices: z.array(text(60, strict)).length(3),
    answer_index: z.number().int().min(0).max(2),
    why: text(160, strict),
  }),
});

const icon = oneOf(ICON_NAMES, 'cap');

/**
 * Section schemas; `available` is the fact keys that have a value for this call. Strict: text past its limit is an
 * error (the model is asked to shorten it); lenient: it is cut with an ellipsis.
 */
export function sectionSchema(id: SectionId, available: readonly FactKey[], strict = false) {
  const has = z.enum(FACT_KEYS).refine((k) => available.includes(k));
  const t = (max: number) => text(max, strict);
  const common = commonOf(strict);
  switch (id) {
    case 'summary':
      return z.object({
        ...common,
        mood: oneOf(['calm', 'cautious', 'excited', 'worried'], 'calm'),
        panels: z.array(z.object({
          stage: oneOf(['now', 'watch', 'exit'], 'now'),
          icon,
          caption: t(80),
          value_ref: has.nullable().catch(null),
        })).min(3).transform((p) => p.slice(0, 3)),
      });
    case 'timing':
      return z.object({
        ...common,
        caption: t(160),
        analogy: t(140),
        must_happen: t(80),
        levels: listOf(has.refine((k) => (LEVEL_KEYS as readonly string[]).includes(k)), 5),
      });
    case 'figures':
      return z.object({
        ...common,
        cards: listOf(z.object({
          figure_key: has,
          plain_name: t(30),
          one_liner: t(100),
          why_here: t(100),
          analogy: t(90),
          emoji: t(8),
        }), 5).refine((c) => c.length > 0, 'no card names an available figure'),
      });
    case 'buy_low':
      return z.object({
        ...common,
        myth: t(90),
        reality: t(140),
        analogy: t(140),
        verdict: oneOf(['cheap_can_get_cheaper', 'wait_for_proof', 'strength_can_continue', 'take_profits', 'fair_price'], 'fair_price'),
      });
    case 'risk':
      return z.object({
        ...common,
        level: oneOf(RISK_LEVELS, 'moderate'),
        score: z.coerce.number().catch(3).transform((n) => Math.min(5, Math.max(1, Math.round(n)))),
        reasons: listOf(z.object({ icon, text: t(70) }), 3).refine((r) => r.length > 0, 'no reasons'),
        sleep_test: t(100),
      });
    case 'portfolio':
      return z.object({
        ...common,
        locker: z.union([z.enum(LOCKERS), z.literal('balanced'), z.literal('growth'), z.literal('speculative')])
          .transform((l) => (l as string) in LOCKER_ALIASES ? LOCKER_ALIASES[l as string]! : (l as (typeof LOCKERS)[number]))
          .catch('none' as const),
        reason: t(140),
        who_its_for: t(90),
        not_for: t(90),
      });
    case 'trend':
      return z.object({
        ...common,
        forecast: oneOf(['sunny', 'partly_cloudy', 'cloudy', 'stormy', 'foggy'], 'foggy'),
        callouts: listOf(z.object({ note_index: z.number().int().min(0), caption: t(70) }), 8),
      });
  }
}

export type SectionSpec = Record<string, unknown>;

export interface Infographics {
  schema_version: 1;
  prompt_version: string;
  model: string;
  sections: Partial<Record<SectionId, SectionSpec>>;
  errors?: Partial<Record<SectionId, string>>;
}
