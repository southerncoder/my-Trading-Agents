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

/** A parsed slide. `overflow` lists the text fields that ran past their limit and were cut. */
export type Validated = { ok: true; spec: SectionSpec; overflow: string[] } | { ok: false; error: string };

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
const NOT_PROSE = new Set(['value_ref', 'figure_key', 'levels', 'stage', 'icon', 'owl_pose', 'owl_prop', 'alt']);

/** Every sentence the reader sees, as [path, text]. Leaves out keys, enum choices and the screen-reader text. */
export function proseFields(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => (NOT_PROSE.has(k) ? [] : proseFields(v, path ? `${path}.${k}` : k)));
}

/** Paths of the text fields that contain digits, other than the two allowed averages and {fact_key} slots. */
export function digitFields(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return /\d/.test(value.replace(/\b(?:50|200)[- ]day\b/gi, '').replace(/\{[a-z0-9_]+\}/g, '')) ? [path] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => (NOT_PROSE.has(k) ? [] : digitFields(v, path ? `${path}.${k}` : k)));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The image must not be asked to show a ticker or a brand. */
export function scrubNames(prompt: string, ticker: string, company?: string): string {
  const full = company?.replace(/[,.]?\s+(inc|corp|corporation|co|company|ltd|plc|holdings|group)\b\.?/gi, '').trim();
  const names = [company, full].filter((n): n is string => !!n && n.length > 2);
  let out = names.reduce((s, n) => s.replace(new RegExp(escapeRe(n), 'gi'), ''), prompt);
  // Tickers can be ordinary words (M, ON), so only the exact upper-case symbol is removed.
  if (ticker) out = out.replace(new RegExp(`(?<![A-Za-z])${escapeRe(ticker)}(?![A-Za-z])`, 'g'), '');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/** Remove {fact_key} slots the call has no value for, so the sentence reads on without a blank. */
export function stripSlots(text: string, factKeys: readonly FactKey[]): string {
  return text.replace(/\s*\{([a-z0-9_]+)\}\s*/g, (slot, key: string) => ((factKeys as readonly string[]).includes(key) ? ` ${slot.trim()} ` : ' ')).replace(/\s{2,}/g, ' ').trim();
}

/** What the owl does in a slide's picture, in the words the image style's {scene} expects. */
export function owlPrompt(pose: string, prop: string): string {
  const poses: Record<string, string> = { stand: 'standing still', point: 'pointing with one wing', lean: 'leaning forward', hold: 'wings raised' };
  const props: Record<string, string> = {
    stopwatch: 'a stopwatch', ruler: 'a ruler', magnifying_glass: 'a magnifying glass', pointer: 'a pointer', umbrella: 'an umbrella', key: 'a key',
  };
  const propText = props[prop] ? `holding ${props[prop]}` : '';
  return [poses[pose] ?? poses.stand, propText].filter(Boolean).join(', ');
}

// Finance words a first-semester student may not know. Each must be defined in `terms` when it is used.
const JARGON = [
  'atr', 'macd', 'rsi', 'breakout', 'pullback', 'momentum', 'volatility', 'volatile', 'support', 'resistance', 'stop-loss', 'stop loss',
  'moving average', 'valuation', 'diversification', 'diversified', 'diversify', 'bullish', 'bearish', 'free cash flow', 'falling knife',
  'overbought', 'oversold', 'correction', 'liquidity', 'drawdown', 'position size', 'position sizing', 'risk tolerance', 'technical analysis',
  'fundamental', 'fundamentals', 'breakeven', 'break-even', 'bull market', 'bear market', 'short selling', 'averaging down', 'p/e', 'market cap',
];

/** The jargon words a slide uses without defining them in `terms`. */
export function undefinedTerms(spec: SectionSpec): string[] {
  const said = proseFields(spec).map(([, text]) => text.toLowerCase()).join(' | ');
  const defined = ((spec.terms ?? []) as { term?: unknown }[]).map((t) => String(t.term ?? '').toLowerCase()).filter(Boolean);
  return JARGON.filter((word) => new RegExp(`\\b${word}\\b`, 'i').test(said) && !defined.some((term) => term.includes(word) || word.includes(term)));
}

/** Wrong quiz choices that no beginner would pick, so they teach nothing when ruled out. */
const OBVIOUS = /\b(guarantee[ds]?|guaranteed|certainly|sure thing|always|never|can'?t lose|cannot lose|no risk|free money)\b/i;
const weakChoices = (quiz: { choices: string[]; answer_index: number } | undefined) =>
  (quiz?.choices ?? []).filter((_, i) => i !== quiz!.answer_index && OBVIOUS.test(quiz!.choices[i]!));

// Money that must never be put at risk, so it belongs in no locker and suits nobody.
const ESSENTIAL = /\b(tuition|rent|emergency (?:fund|money|savings)|financial aid|student loans?|groceries)\b/i;

/**
 * Sentences to show the model once, each asking for a small rewrite. They never cost a slide: a slide that still has
 * them the second time is kept as it is.
 */
export function softProblems(id: SectionId, spec: SectionSpec, factKeys: readonly FactKey[]): string[] {
  const out: string[] = [];
  const terms = undefinedTerms(spec);
  if (terms.length) out.push(`A freshman may not know these words: ${terms.join(', ')}. Add each to terms with a plain meaning of at most twelve words.`);
  const weak = [...weakChoices(spec.quiz as { choices: string[]; answer_index: number } | undefined), ...weakChoices((spec.story as { predict?: { choices: string[]; answer_index: number } } | undefined)?.predict)];
  if (weak.length) out.push(`These wrong choices are obviously false, so they teach nothing: ${weak.map((w) => `"${w}"`).join(', ')}. Make each wrong choice the plausible mistake a beginner would make.`);
  if (id === 'risk' && factKeys.includes('atr_pct') && !/\{atr_pct\}/.test(String(spec.sleep_test))) {
    out.push('sleep_test: say how far this stock usually moves in a day by writing {atr_pct} in the sentence, then ask whether the reader could watch that without selling in a panic.');
  }
  if (id === 'portfolio' && ESSENTIAL.test(String(spec.who_its_for))) {
    out.push('who_its_for must not be money for tuition, rent or emergencies: nobody should invest money they cannot afford to lose.');
  }
  return out;
}

const LIGHT: Record<CallTiming, 'green' | 'amber' | 'red'> = { now: 'green', trigger: 'amber', wait: 'amber', exit: 'red' };
const SCORE_RANGE = { conservative: [1, 2], moderate: [3, 3], aggressive: [4, 5] } as const;

function derive(id: SectionId, spec: SectionSpec, ctx: ValidateContext): void {
  // The comic always reads now, watch, exit, whatever the model called the panels.
  if (id === 'summary') (spec.panels as { stage: string }[]).forEach((p, i) => { p.stage = ['now', 'watch', 'exit'][i]!; });
  if (id === 'timing') {
    spec.light = LIGHT[ctx.timing];
    spec.arrow = ctx.triggerType === 'breakout' ? 'up' : ctx.triggerType === 'pullback' ? 'down' : 'none';
  }
  if (id === 'risk') {
    const named = RISK_LEVELS.filter((l) => new RegExp(`\\b${l}\\b`, 'i').test(ctx.professorText));
    if (named.length === 1) spec.level = named[0];
    const [lo, hi] = SCORE_RANGE[spec.level as keyof typeof SCORE_RANGE];
    spec.score = Math.min(hi, Math.max(lo, spec.score as number));
  }
  if (id === 'trend') spec.callouts = (spec.callouts as { note_index: number }[]).filter((c) => c.note_index < ctx.noteCount);
}

/**
 * Parse one section's JSON against its schema and apply the fields that code decides. Text past its limit is cut and
 * reported in `overflow`; only a right answer that puts essential money at risk, or a malformed slide, is rejected.
 */
export function validateSection(id: SectionId, raw: unknown, ctx: ValidateContext): Validated {
  const strict = sectionSchema(id, ctx.factKeys, true).safeParse(raw);
  let overflow: string[] = [];
  let data: unknown;
  if (strict.success) {
    data = strict.data;
  } else {
    const tooLong = (i: { code: string; origin?: unknown }) => i.code === 'too_big' && typeof i.origin === 'string';
    const other = strict.error.issues.find((i) => !tooLong(i));
    if (other) return { ok: false, error: `${other.path.join('.') || 'reply'}: ${other.message ?? 'invalid'}` };
    const lenient = sectionSchema(id, ctx.factKeys).safeParse(raw);
    if (!lenient.success) return { ok: false, error: 'reply: invalid' };
    overflow = strict.error.issues.filter(tooLong).map((i) => i.path.join('.'));
    data = lenient.data;
  }
  const spec = data as SectionSpec;
  if (id === 'portfolio') {
    const answer = (spec.quiz as { choices: string[]; answer_index: number }).choices[(spec.quiz as { answer_index: number }).answer_index] ?? '';
    const found = answer.match(ESSENTIAL);
    if (found) return { ok: false, error: `quiz.choices: "${found[0]}" is money that belongs in no locker, so it cannot be the right answer` };
  }
  for (const [path, text] of proseFields(spec)) {
    const stripped = stripSlots(text, ctx.factKeys);
    if (stripped !== text) specAtPath(spec, path, stripped);
  }
  spec.terms = ((spec.terms ?? []) as { term: string }[]).filter((t) => proseFields(spec).some(([, text]) => text.toLowerCase().includes(t.term.toLowerCase())));
  spec.art_prompt = owlPrompt(String(spec.owl_pose), String(spec.owl_prop));
  derive(id, spec, ctx);
  spec.quiz = placeAnswer(spec.quiz as { question: string; choices: string[]; answer_index: number });
  return { ok: true, spec, overflow };
}

/** Set the text at a dotted path. */
function specAtPath(spec: SectionSpec, path: string, value: string): void {
  const keys = path.split('.');
  let at: unknown = spec;
  for (const key of keys.slice(0, -1)) at = (at as Record<string, unknown>)[key];
  (at as Record<string, unknown>)[keys[keys.length - 1]!] = value;
}
