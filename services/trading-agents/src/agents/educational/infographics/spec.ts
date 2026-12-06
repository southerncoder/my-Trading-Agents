/**
 * The contract for the Professor's slides. The model writes words and makes choices; it never writes
 * digits. The app draws each slide and fills the numbers from the ledger row.
 * Mirrored in services/web-frontend/src/components/stock/infographics/spec.ts.
 */
import { z } from 'zod';

export const SECTION_IDS = ['summary', 'timing', 'figures', 'buy_low', 'risk', 'portfolio', 'trend'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const FACT_KEYS = [
  'price', 'trigger_price', 'walk_away', 'ma50', 'ma200', 'atr', 'confidence',
  'downside_pct', 'trigger_gap_pct', 'price_change_pct', 'nights_tracked',
] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export const LEVEL_KEYS = ['price', 'trigger_price', 'walk_away', 'ma50', 'ma200'] as const;

export const ICON_NAMES = [
  'clock', 'eye', 'door', 'shield', 'scale', 'rocket', 'umbrella', 'piggy_bank', 'cap', 'trend_up', 'trend_down',
  'pause', 'flag', 'target', 'alert', 'briefcase', 'lock', 'sun', 'cloud', 'rain', 'bolt',
] as const;

export const RISK_LEVELS = ['conservative', 'moderate', 'aggressive'] as const;

/** Where the right answer sits: spread over the three slots by the question, not always where a model puts it. */
export function placeAnswer<T extends { question: string; choices: string[]; answer_index: number }>(q: T): T {
  const slot = [...q.question].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 3;
  const right = q.choices[q.answer_index]!;
  const others = q.choices.filter((_, i) => i !== q.answer_index);
  others.splice(slot, 0, right);
  return { ...q, choices: others, answer_index: slot };
}

/** Trim over-long text with an ellipsis rather than rejecting the slide. */
const text = (max: number) =>
  z.string().trim().min(1).transform((s) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`));
const oneOf = <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.enum(values).catch(fallback as never);
/** A list that quietly loses the entries that do not fit, then keeps at most `max`. */
const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.array(z.unknown()).transform((a) => a.flatMap((v) => {
    const r = item.safeParse(v);
    return r.success ? [r.data as z.output<T>] : [];
  }).slice(0, max));

const quiz = z.object({
  question: text(120),
  choices: z.array(text(60)).length(3),
  answer_index: z.number().int().min(0).max(2),
  why: text(160),
});

const common = {
  headline: text(60),
  takeaway: text(90),
  alt: text(200),
  art_prompt: text(300),
  quiz,
};

const icon = oneOf(ICON_NAMES, 'cap');

/** Section schemas; `available` is the fact keys that have a value for this call. */
export function sectionSchema(id: SectionId, available: readonly FactKey[]) {
  const has = z.enum(FACT_KEYS).refine((k) => available.includes(k));
  switch (id) {
    case 'summary':
      return z.object({
        ...common,
        mood: oneOf(['calm', 'cautious', 'excited', 'worried'], 'calm'),
        panels: z.array(z.object({
          stage: oneOf(['now', 'watch', 'exit'], 'now'),
          icon,
          caption: text(80),
          value_ref: has.nullable().catch(null),
        })).min(3).transform((p) => p.slice(0, 3)),
      });
    case 'timing':
      return z.object({
        ...common,
        caption: text(160),
        analogy: text(140),
        must_happen: text(80),
        levels: listOf(has.refine((k) => (LEVEL_KEYS as readonly string[]).includes(k)), 5),
      });
    case 'figures':
      return z.object({
        ...common,
        cards: listOf(z.object({
          figure_key: has,
          plain_name: text(30),
          one_liner: text(100),
          why_here: text(100),
          analogy: text(90),
          emoji: text(8),
        }), 5).refine((c) => c.length > 0, 'no card names an available figure'),
      });
    case 'buy_low':
      return z.object({
        ...common,
        myth: text(90),
        reality: text(140),
        analogy: text(140),
        verdict: oneOf(['cheap_can_get_cheaper', 'wait_for_proof', 'strength_can_continue', 'take_profits', 'fair_price'], 'fair_price'),
      });
    case 'risk':
      return z.object({
        ...common,
        level: oneOf(RISK_LEVELS, 'moderate'),
        score: z.coerce.number().catch(3).transform((n) => Math.min(5, Math.max(1, Math.round(n)))),
        reasons: listOf(z.object({ icon, text: text(70) }), 3).refine((r) => r.length > 0, 'no reasons'),
        sleep_test: text(100),
      });
    case 'portfolio':
      return z.object({
        ...common,
        locker: oneOf(['conservative', 'balanced', 'growth', 'speculative', 'none'], 'none'),
        reason: text(140),
        who_its_for: text(90),
        not_for: text(90),
      });
    case 'trend':
      return z.object({
        ...common,
        forecast: oneOf(['sunny', 'partly_cloudy', 'cloudy', 'stormy', 'foggy'], 'foggy'),
        callouts: listOf(z.object({ note_index: z.number().int().min(0), caption: text(70) }), 8),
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
