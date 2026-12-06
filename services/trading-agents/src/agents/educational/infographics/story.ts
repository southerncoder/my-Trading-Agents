/**
 * The storybook that goes with a slide: three comic panels that act out the slide's point, ending on a real
 * number. Same rule as the rest of the contract: the model writes words and makes choices, never digits; the app
 * draws the speech bubbles and fills in the number. Mirrored in services/web-frontend/src/components/stock/infographics/spec.ts.
 */
import { z } from 'zod';
import { FACT_KEYS, placeAnswer, type FactKey, type SectionId } from './spec';
import { scrubNames } from './validate';

/** Slides whose point is an argument that a short story can prove; the rest are plain exposition. */
export const STORY_SECTIONS: readonly SectionId[] = ['timing', 'buy_low', 'risk'];

export const CAST = ['ivy', 'cal', 'professor'] as const;
export type CastId = (typeof CAST)[number];

const text = (max: number) =>
  z.string().trim().min(1).transform((s) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`));

/** Story schema; `available` is the fact keys that have a value for this call. */
export function storySchema(available: readonly FactKey[]) {
  const has = z.enum(FACT_KEYS).refine((k) => available.includes(k));
  return z.object({
    panels: z.array(z.object({
      who: z.enum(CAST),
      scene: text(240),
      bubble: text(80),
      proof: has.nullable().catch(null),
    })).length(3),
    predict: z.object({
      question: text(100),
      choices: z.array(text(50)).length(3),
      answer_index: z.number().int().min(0).max(2),
      why: text(140),
    }),
  });
}

export type Story = z.output<ReturnType<typeof storySchema>>;

const NOT_PROSE = new Set(['who', 'proof']);

/** Paths of story text fields holding digits (the 50 and 200 day averages are allowed). */
export function storyDigitFields(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return /\d/.test(value.replace(/\b(?:50|200)[- ]day\b/gi, '')) ? [path] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => (NOT_PROSE.has(k) ? [] : storyDigitFields(v, path ? `${path}.${k}` : k)));
}

export type ValidatedStory = { ok: true; story: Story } | { ok: false; error: string };

export function validateStory(raw: unknown, factKeys: readonly FactKey[], names: { ticker: string; company?: string | undefined } = { ticker: '' }): ValidatedStory {
  const parsed = storySchema(factKeys).safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `story.${issue?.path.join('.') || 'reply'}: ${issue?.message ?? 'invalid'}` };
  }
  const story = parsed.data;
  // The image model must not be asked to draw a ticker or a brand.
  for (const panel of story.panels) panel.scene = scrubNames(panel.scene, names.ticker, names.company);
  // The Professor closes every story; the students act it out before.
  story.panels[2]!.who = 'professor';
  story.predict = placeAnswer(story.predict);
  // Panel three lands on a real number, so it must name one.
  if (!story.panels[2]!.proof) return { ok: false, error: 'story.panels.2.proof: the last panel must name a figure' };
  return { ok: true, story };
}
