/**
 * The storybook that goes with a slide: three comic panels that act out the slide's point, ending on a real
 * number. Same rule as the rest of the contract: the model writes words and makes choices, never digits; the app
 * composes each picture from `action` and `object` and fills in the number. Mirrored in
 * services/web-frontend/src/components/stock/infographics/spec.ts.
 */
import { z } from 'zod';
import { FACT_KEYS, placeAnswer, type FactKey, type SectionId } from './spec';
import { scrubNames } from './validate';

/** Slides whose point is an argument that a short story can prove; the rest are plain exposition. */
export const STORY_SECTIONS: readonly SectionId[] = ['timing', 'buy_low', 'risk'];

export const CAST = ['ivy', 'cal', 'professor'] as const;
export type CastId = (typeof CAST)[number];

/** How the owl relates to the object: the picture the app composes for a panel. */
export const ACTIONS = ['reach', 'push', 'run', 'wait', 'point', 'turn_away'] as const;
export type StoryAction = (typeof ACTIONS)[number];

/** The one thing in a panel besides the owl. */
export const OBJECTS = [
  'door_closed', 'door_open', 'box_falling', 'box_grounded', 'knife', 'flag', 'clock', 'target', 'wall', 'ladder', 'wave',
  'stoplight_red', 'stoplight_green', 'bus',
] as const;
export type StoryObject = (typeof OBJECTS)[number];

const text = (max: number, strict: boolean) => {
  const base = z.string().trim().min(1);
  return strict
    ? base.max(max)
    : base.transform((s) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`));
};

/** Story schema; `available` is the fact keys that have a value for this call. Strict: a bubble or quiz answer past its limit is an error. */
export function storySchema(available: readonly FactKey[], strict = false) {
  const has = z.enum(FACT_KEYS).refine((k) => available.includes(k));
  return z.object({
    panels: z.array(z.object({
      who: z.enum(CAST),
      scene: text(240, false),
      action: z.enum(ACTIONS),
      object: z.enum(OBJECTS),
      bubble: text(80, strict),
      proof: has.nullable().catch(null),
    })).length(3),
    predict: z.object({
      question: text(100, strict),
      choices: z.array(text(50, strict)).length(3),
      answer_index: z.number().int().min(0).max(2),
      why: text(140, strict),
    }),
  });
}

export type Story = z.output<ReturnType<typeof storySchema>>;

const NOT_PROSE = new Set(['who', 'proof', 'action', 'object']);

/** Paths of story text fields holding digits (the 50 and 200 day averages, and fact slots, are allowed). */
export function storyDigitFields(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return /\d/.test(value.replace(/\b(?:50|200)[- ]day\b/gi, '').replace(/\{[a-z0-9_]+\}/g, '')) ? [path] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => (NOT_PROSE.has(k) ? [] : storyDigitFields(v, path ? `${path}.${k}` : k)));
}

export type ValidatedStory = { ok: true; story: Story; overflow: string[] } | { ok: false; error: string };

/**
 * Parse and tidy a story. A speech bubble or quiz answer past its limit is reported in `overflow` instead of
 * being cut, so the model can be asked to shorten it.
 */
export function validateStory(raw: unknown, factKeys: readonly FactKey[], names: { ticker: string; company?: string | undefined } = { ticker: '' }): ValidatedStory {
  const strict = storySchema(factKeys, true).safeParse(raw);
  if (strict.success) return finish(strict.data, factKeys, names, []);
  const tooLong = (i: z.core.$ZodIssue) => i.code === 'too_big' && typeof i.origin === 'string';
  const other = strict.error.issues.find((i) => !tooLong(i));
  if (other) return { ok: false, error: `story.${other.path.join('.') || 'reply'}: ${other.message}` };
  const parsed = storySchema(factKeys).safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'story: invalid' };
  return finish(parsed.data, factKeys, names, strict.error.issues.filter(tooLong).map((i) => i.path.join('.')));
}

function finish(story: Story, _factKeys: readonly FactKey[], names: { ticker: string; company?: string | undefined }, overflow: string[]): ValidatedStory {
  // The picture must not be asked to show a ticker or a brand.
  for (const panel of story.panels) panel.scene = scrubNames(panel.scene, names.ticker, names.company);
  // The Professor closes every story; the students act it out before.
  story.panels[2]!.who = 'professor';
  story.predict = placeAnswer(story.predict);
  // Panel three lands on a real number, so it must name one.
  if (!story.panels[2]!.proof) return { ok: false, error: 'story.panels.2.proof: the last panel must name a figure' };
  return { ok: true, story, overflow };
}
