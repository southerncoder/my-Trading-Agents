import type { CallTiming } from '../professor';
import { RISK_LEVELS, placeAnswer, sectionSchema, type FactKey, type SectionId, type SectionSpec } from './spec';

export interface ValidateContext {
  ticker: string;
  company?: string | undefined;
  factKeys: readonly FactKey[];
  timing: CallTiming;
  triggerType: string | null;
  /** The Professor's text for this section. */
  professorText: string;
  noteCount: number;
}

export type Validated = { ok: true; spec: SectionSpec } | { ok: false; error: string };

/** The model's fenced JSON block (or its outermost braces); null when neither parses. */
export function extractJson(reply: string): unknown {
  const fenced = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].pop()?.[1];
  const braces = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
  for (const c of [fenced, braces]) {
    if (!c) continue;
    try {
      // Same repair as the Professor's parser: drop LaTeX-style escapes (\%, \$) that are not valid JSON.
      return JSON.parse(c.replace(/\\(?!["\\/bfnrtu])/g, ''));
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

// Fields holding keys or enum values rather than prose ("ma50" is not a digit the reader sees).
const NOT_PROSE = new Set(['value_ref', 'figure_key', 'levels', 'stage', 'icon']);

/** Paths of the text fields that contain digits, other than the two allowed averages. */
export function digitFields(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return /\d/.test(value.replace(/\b(?:50|200)[- ]day\b/gi, '')) ? [path] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => (NOT_PROSE.has(k) ? [] : digitFields(v, path ? `${path}.${k}` : k)));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The image model must not be asked to draw a ticker or a brand. */
export function scrubNames(prompt: string, ticker: string, company?: string): string {
  const full = company?.replace(/[,.]?\s+(inc|corp|corporation|co|company|ltd|plc|holdings|group)\b\.?/gi, '').trim();
  const names = [company, full].filter((n): n is string => !!n && n.length > 2);
  let out = names.reduce((s, n) => s.replace(new RegExp(escapeRe(n), 'gi'), ''), prompt);
  // Tickers can be ordinary words (M, ON), so only the exact upper-case symbol is removed.
  if (ticker) out = out.replace(new RegExp(`(?<![A-Za-z])${escapeRe(ticker)}(?![A-Za-z])`, 'g'), '');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/** Words that mean the model described the picture's setting or another object. The software draws the setting from the stock's real data, so the art prompt may only say what the owl does with a small hand prop. */
const SETTING = /\b(landscape|mountains?|hills?|valley|cliffs?|slopes?|roads?|paths?|bridge|river|rooms?|classroom|hallway|library|desks?|tables?|kitchen|rooftops?|roofs?|buildings?|school|campus|playground|signs?|banner|chalkboard|charts?|graphs?|crosswalk|bus stop|machines?|thermometer|pots?|weather|rain|snow|sky|city|forest|garden|fields?|street|town|market|suitcases?|luggage|backpacks?|boxes|crates?|ladders?|fences?|doors?|houses?|towers?|cars?|boats?|trees?)\b/gi;

/** The setting words in an art prompt: empty when it only says what the owl does. */
export const settingWords = (artPrompt: string): string[] => (artPrompt.match(SETTING) ?? []).map((w) => w.toLowerCase());

const LIGHT: Record<CallTiming, 'green' | 'amber' | 'red'> = { now: 'green', trigger: 'amber', wait: 'amber', exit: 'red' };
const SCORE_RANGE = { conservative: [1, 2], moderate: [3, 3], aggressive: [4, 5] } as const;

function derive(id: SectionId, spec: any, ctx: ValidateContext): void {
  // The comic always reads now, watch, exit, whatever the model called the panels.
  if (id === 'summary') spec.panels.forEach((p: { stage: string }, i: number) => { p.stage = ['now', 'watch', 'exit'][i]!; });
  if (id === 'timing') {
    spec.light = LIGHT[ctx.timing];
    spec.arrow = ctx.triggerType === 'breakout' ? 'up' : ctx.triggerType === 'pullback' ? 'down' : 'none';
  }
  if (id === 'risk') {
    const named = RISK_LEVELS.filter((l) => new RegExp(`\\b${l}\\b`, 'i').test(ctx.professorText));
    if (named.length === 1) spec.level = named[0];
    const [lo, hi] = SCORE_RANGE[spec.level as keyof typeof SCORE_RANGE];
    spec.score = Math.min(hi, Math.max(lo, spec.score));
  }
  if (id === 'trend') spec.callouts = spec.callouts.filter((c: { note_index: number }) => c.note_index < ctx.noteCount);
}

/** Parse one section's JSON against its schema and apply the fields that code decides. */
export function validateSection(id: SectionId, raw: unknown, ctx: ValidateContext): Validated {
  const parsed = sectionSchema(id, ctx.factKeys).safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue?.path.join('.') || 'reply'}: ${issue?.message ?? 'invalid'}` };
  }
  const spec = parsed.data as any;
  spec.art_prompt = scrubNames(spec.art_prompt, ctx.ticker, ctx.company);
  derive(id, spec, ctx);
  spec.quiz = placeAnswer(spec.quiz);
  return { ok: true, spec };
}
